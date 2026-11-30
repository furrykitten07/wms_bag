import csv
import io
import json
import os
import re
import openpyxl
import pandas as pd


def clean_str(val):
    if val is None:
        return ""
    s = str(val).strip()
    if s.lower() in ["nan", "none", "null", "undefined"]:
        return ""
    return re.sub(r"\s+", " ", s)


def parse_excel_rows(excel_path):
    """Stream-read semicolon-delimited CSV lines embedded inside Excel rows."""
    wb = openpyxl.load_workbook(excel_path, read_only=True, data_only=True)
    ws = wb.active
    raw_lines = []
    for r_idx, row_vals in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        vals = [str(v) for v in row_vals if v is not None]
        if vals:
            raw_lines.append((r_idx, ",".join(vals)))
    wb.close()

    reconstructed = []
    buffer = ""
    start_row = 0
    for r, line in raw_lines:
        if not buffer:
            start_row = r
            buffer = line
        else:
            buffer += "\n" + line

        if buffer.count('"') % 2 == 0:
            reconstructed.append((start_row, buffer))
            buffer = ""
    if buffer:
        reconstructed.append((start_row, buffer))

    parsed_rows = []
    for start_r, line in reconstructed:
        try:
            row = next(csv.reader(io.StringIO(line), delimiter=";"))
            if len(row) >= 7:
                parsed_rows.append((start_r, row))
        except Exception as e:
            print(f"Error parsing row {start_r}: {e}")
    return parsed_rows


def is_november_2026_date(d):
    if not d:
        return False
    return d.startswith("2026-11-") or (d.startswith("11/") and d.endswith("/2026"))


def extract_day(d):
    if not d or d == "0000-00-00":
        return None
    if re.match(r"^\d{4}-\d{2}-\d{2}$", d):
        try:
            return max(1, min(30, int(d.split("-")[2])))
        except ValueError:
            return None
    if "/" in d:
        parts = d.split("/")
        if len(parts) == 3:
            try:
                return max(1, min(30, int(parts[1])))
            except ValueError:
                return None
    return None


def main():
    excel_path = "data/det_spk (november).xlsx"
    print(f"Loading {excel_path} with openpyxl (read_only=True)...")
    parsed_rows = parse_excel_rows(excel_path)
    print(f"Total parsed rows from Excel: {len(parsed_rows)}")

    # 1. Load Daftarkapal mapping
    df_k = pd.read_csv("data/clean_daftarkapal.csv")
    kapal_map = {}
    for _, r in df_k.iterrows():
        no_val = str(r["No"]).strip()
        k_real = str(r["kapal_real"]).strip()
        kapal_map[no_val] = k_real
    kapal_map["0"] = "Bahtera Adhiguna"

    # 2. Read existing demoSeedData.ts and collect base TUG 5 records + existing SPKs
    seed_path = "src/demoSeedData.ts"
    with open(seed_path, "r", encoding="utf-8") as f:
        content = f.read()

    idx_tug5 = content.find("export const demoMaterialRequests: MaterialRequest[] = [")
    idx_tug6 = content.find("export const demoMaterialRequestsTUG6: MaterialRequest[] = [")
    if idx_tug5 == -1 or idx_tug6 == -1:
        raise ValueError("Could not find demoMaterialRequests marker in src/demoSeedData.ts")

    prefix = "export const demoMaterialRequests: MaterialRequest[] = "
    json_existing_str = content[idx_tug5 + len(prefix):idx_tug6].strip().rstrip(";")
    existing_tug5 = json.loads(json_existing_str)
    print(f"Existing TUG 5 records in demoSeedData: {len(existing_tug5)}")

    # Strip any prior mr-november-* records for idempotency
    base_tug5 = [mr for mr in existing_tug5 if not mr.get("id", "").startswith("mr-november-")]
    print(f"Base TUG 5 records (excluding any previous november): {len(base_tug5)}")

    existing_spks = set()
    max_seq = 717
    for mr in base_tug5:
        for field in ["work_order_ref", "spk_number"]:
            val = mr.get(field)
            if val:
                existing_spks.add(str(val).strip().upper())
        req_num = str(mr.get("request_number", ""))
        m = re.search(r"(\d+)$", req_num)
        if m:
            max_seq = max(max_seq, int(m.group(1)))

    # 3. Filter candidate rows for November 2026:
    # - New rows added after October dump (no=43572 ends at excel_row 37003)
    # - Or rows with explicit 2026-11 date
    nov_candidates = []
    for start_r, row in parsed_rows:
        is_new = start_r >= 37004
        is_nov_date = False
        for c_idx in [8, 12, 15, 18]:
            if len(row) > c_idx and is_november_2026_date(row[c_idx].strip()):
                is_nov_date = True
                break
        if is_new or is_nov_date:
            nov_candidates.append((start_r, row))

    print(f"Total November candidate rows: {len(nov_candidates)}")

    # 4. Group candidate rows by SPK, excluding SPKs already present in base_tug5
    by_spk = {}
    skipped_existing_spks = set()
    for start_r, row in nov_candidates:
        spk = row[1].strip()
        if not spk:
            continue
        if spk.upper() in existing_spks:
            skipped_existing_spks.add(spk)
            continue
        by_spk.setdefault(spk, []).append((start_r, row))

    print(f"Skipped SPKs already in base seed: {len(skipped_existing_spks)}")
    print(f"Total distinct new SPKs for November: {len(by_spk)}")

    def resolve_vessel_name(spk_num, items):
        k_id = ""
        for _, row in items:
            if len(row) > 2 and row[2].strip():
                k_id = row[2].strip()
                break

        if k_id in kapal_map:
            return kapal_map[k_id]

        spk_str = str(spk_num)
        fallback_codes = {
            "2201": "Srikandi Baruna 2201",
            "2202": "Srikandi Baruna 2202",
            "2206": "Srikandi Baruna 2206",
            "2207": "Srikandi Baruna 2207",
            "2001": "Srikandi Baruna 2001",
            "2002": "Srikandi Baruna 2002",
            "2003": "Srikandi Baruna 2003",
            "2004": "Srikandi Baruna 2004",
            "3001": "Baruna Power 3001",
            "3004": "Baruna Power 3004",
            "3005": "Baruna Power 3005",
            "3301": "Baruna Power 3301",
            "3302": "Baruna Power 3302",
        }
        for code, name in fallback_codes.items():
            if code in spk_str:
                return name

        return "Kartini Baruna"

    def resolve_november_date(spk_idx, items):
        # 1. Explicit 2026-11 date in priority columns
        for _, row in items:
            for c_idx in [8, 18, 15, 12]:
                if len(row) > c_idx:
                    d = row[c_idx].strip()
                    if is_november_2026_date(d):
                        day = extract_day(d)
                        if day is not None:
                            return f"2026-11-{day:02d}"

        # 2. Preserve day-of-month from any valid date on the SPK
        for _, row in items:
            for c_idx in [8, 18, 15, 12]:
                if len(row) > c_idx:
                    d = row[c_idx].strip()
                    day = extract_day(d)
                    if day is not None:
                        return f"2026-11-{day:02d}"

        # 3. Deterministic spread across November 2026
        day = 1 + (spk_idx % 28)
        return f"2026-11-{day:02d}"

    # 5. Build November MaterialRequests
    november_mrs = []
    spk_idx = 0
    total_items = 0

    for no_spk, group_items in by_spk.items():
        spk_idx += 1
        seq_num = max_seq + spk_idx
        vessel = resolve_vessel_name(no_spk, group_items)
        req_date = resolve_november_date(spk_idx, group_items)

        mr_items = []
        item_idx = 0
        for _, row in group_items:
            item_idx += 1
            uraian = clean_str(row[3]) if len(row) > 3 else "Suku Cadang Perbaikan"
            if not uraian:
                uraian = "Suku Cadang Perbaikan"

            pno = clean_str(row[4]) if len(row) > 4 else "-"
            if not pno or pno.lower() in ["nan", "none", "", "--", "-"]:
                pno = "-"

            try:
                qty_raw = row[5] if len(row) > 5 else "1"
                qty = float(qty_raw.replace(",", ".")) if qty_raw else 1.0
                if qty <= 0:
                    qty = 1.0
                if qty.is_integer():
                    qty = int(qty)
            except Exception:
                qty = 1

            satuan = clean_str(row[6]) if len(row) > 6 else "pcs"
            if not satuan:
                satuan = "pcs"

            price = 0
            if len(row) > 7 and row[7]:
                try:
                    price = float(row[7].replace(",", "."))
                except Exception:
                    price = 0

            mr_items.append({
                "spare_part_id": f"sp-november-{spk_idx}-{item_idx}",
                "spare_part_name": uraian,
                "part_number": pno,
                "unit": satuan,
                "avg_monthly_usage": 1,
                "remaining_stock": 10,
                "requested_qty": qty,
                "unit_price": price,
                "notes": f"Permintaan SPK {no_spk}",
                "item_status": "Pending"
            })
            total_items += 1

        first_uraian = mr_items[0]["spare_part_name"][:50]
        remarks = f"Permintaan Material Umum TUG 5 untuk SPK {no_spk} - {first_uraian}"

        mr_obj = {
            "id": f"mr-november-{spk_idx}",
            "request_number": f"MR-2026-{seq_num:06d}",
            "tug5_number": f"TUG5-2026-{seq_num}",
            "tug6_number": f"TUG6-2026-{seq_num}",
            "vessel_name": vessel,
            "request_date": req_date,
            "requester_name": f"Chief Engineer {vessel}",
            "warehouse_name": "Gudang Merak",
            "delivery_address": f"Pelabuhan Merak, Cilegon, Banten, SPK {no_spk}",
            "work_order_ref": str(no_spk),
            "spk_number": str(no_spk),
            "spk_id": f"spk-november-{spk_idx}",
            "account_code": "BPP",
            "function_code": "ARMADA",
            "urgency": "NORMAL",
            "department": "Engine Room",
            "remarks": remarks,
            "status": "Submitted",
            "alfin_signed": False,
            "emir_signed": False,
            "sumbono_signed": False,
            "aldi_signed": False,
            "items": mr_items,
            "created_at": f"{req_date}T08:30:00.000Z",
            "updated_at": f"{req_date}T09:00:00.000Z"
        }
        november_mrs.append(mr_obj)

    print(f"Generated {len(november_mrs)} November TUG 5 requests with {total_items} items.")

    os.makedirs("scratch", exist_ok=True)
    with open("scratch/november_tug5_generated.json", "w", encoding="utf-8") as f:
        json.dump(november_mrs, f, indent=2, ensure_ascii=False)
    print("Saved to scratch/november_tug5_generated.json.")

    # 6. Update src/demoSeedData.ts
    print(f"Updating {seed_path}...")
    combined_tug5 = base_tug5 + november_mrs
    print(f"Combined total TUG 5 requests in demoSeedData: {len(combined_tug5)}")

    json_tug5_str = json.dumps(combined_tug5, indent=2, ensure_ascii=False)
    new_content = (
        content[:idx_tug5] +
        prefix +
        json_tug5_str +
        ";\n\n" +
        content[idx_tug6:]
    )

    with open(seed_path, "w", encoding="utf-8") as f:
        f.write(new_content)

    print(f"Successfully updated {seed_path}!")


if __name__ == "__main__":
    main()
