# Project Breakwater · Karnataka

**Demo case `DEMO-BREAKWATER-KA`** · 3–10 April 2026 · All clock times are IST. The records and people are fictional. Mysuru, Mandya and Bengaluru are real map locations. The sources identify cities, so the map shows area references.

## Opening script

> Days before the pre-monsoon readiness review, an engineer checking floodgate equipment at a Mysuru market finds a signed certificate saying all six actuators passed inspection. Her signed gate log shows only two. The contractor says the other four went to a stores yard in Mandya for bench testing. Bengaluru releases ₹12 lakh before the discrepancy is resolved. We will check what was delivered, who signed the certificate, and where the money went.

## The people and accounts

| Who | What the file says | What to check |
| --- | --- | --- |
| Farah Mehta | Site engineer. The Mysuru gate extract records her presence. | Compare the two accepted serial numbers with the certificate and trace the remaining four. |
| Devika Sen, BW01 | Filing director of North Quay Fabrication. The custody index names her identifier against BW-31. | Check the signature candidate against the certified register before accepting it. |
| Devika Sen, BW09 | Inspection witness with a different identifier. | Reject this candidate for the filing signature after looking at the original source. |
| Omar Rao, BW02 | Supplier representative. | The project directory lists a contact line. Check call direction and timing. |
| Lina Bose, BW03 | Clearing agent. | The account records trace a transfer through the clearing leg. The directory associates a separate contact line with this role. |

**Civic Test / GRANT-01** is the source of the original ₹12 lakh. **Civic Test / OPS-02** is a separate operations account that pays routine vendors and the emergency pump invoice. Select **Aster Bank / BW-101**, the account named for North Quay Fabrication, to show the first payment and the later return.

## The chronology

| When (IST) | Place or record | What happened in the source |
| --- | --- | --- |
| 3 Apr · 16:40 | Mysuru, gate log MYS-23 | Farah is recorded at the site. Two accepted production serials, A-01 and A-02, appear in the gate extract. |
| 5 Apr · 17:25 | Mandya, receipt MDY-17 | The yard signs for one test rig and zero production actuators. The dispatch manifest lists A-03 to A-06 and lacks their signed goods receipt. The inward extract covers this delivery window. |
| 6 Apr · 08:42 | Mysuru, FIR | At inspection, Farah finds that certificate BW-31 says six passed. The source logs two. |
| 6 Apr · 08:46 → 08:51 | Call detail report | Site line calls the treasury duty desk for 104 seconds. At 08:51 the treasury line calls the line listed for the director for 43 seconds. |
| 6 Apr · 08:55 | Bengaluru, FIR | The source places the milestone meeting here. |
| 6 Apr · 09:00 | BW-W01 | Civic Test / GRANT-01 pays ₹12.00 lakh to Aster / BW-101. |
| 6 Apr · 09:05 → 09:12 | CDR and BW-W02 | Director-listed line calls supplier-listed line for 38 seconds. Seven minutes after the call started, Aster pays ₹11.00 lakh to Tern / BW-202. |
| 6 Apr · 09:33 → 09:39 | CDR and BW-W03 | Supplier-listed line calls clearing-listed line for 62 seconds. Six minutes after the call started, Tern pays ₹10.30 lakh to Meridian / BW-303. |
| 6 Apr · 10:10 → 10:18 | CDR and BW-W04 | Clearing-listed line calls director-listed line for 57 seconds. Eight minutes after the call started, Meridian pays ₹9.50 lakh to Aster. |
| 8 Apr · 14:10 | BW-CONTROL | The operations account pays ₹12.50 lakh for three portable emergency pumps on a separate work order. The court exhibit references the acceptance note. |
| 10 Apr · 11:15 | Bengaluru, preservation hearing | The fictional interim order preserves the certificate, gate, bank and call records. It also differentiates BW01 and BW09. |

The CDR contains **12 directed calls** across four dates. It records who called which **listed line**, when and for how long. Its fictional directory is on exhibit 07. The timings are consistent with coordination and make the related records worth checking. A CDR supplies neither the speaker's identity nor the conversation, and provides no map location here. The file includes routine checks on 3 and 8 April and follow-up calls after the transfer sequence.

## Eight-minute demonstration

1. **Open the case and lead with the map (1 minute).** Select `DEMO-BREAKWATER-KA`, then open **Timeline → Places from documents**. Click **Mysuru** for the gate and inspection records, **Mandya** for the receipt source, and **Bengaluru** for the meeting and hearing. Open the Mandya source and point to “one test rig and zero production actuators.” The three markers group five reviewed events. **Recorded events** puts the timed locations and wire records in order.
2. **Show how the evidence arrived (1 minute).** Under **Import records**, show the file intake categories. The case already contains the original scanned FIR and call report, a wire PDF, a date-only statement, a court PDF, the exhibit index and the gate annex. In **Quality**, show retained source rows and replay one. Use the bundled exhibits if you want to demonstrate a fresh import into a separate case. The JSON index embeds the demo case ID and needs that field updated for a different case.
3. **Show the four payments (1½ minutes).** Open **Graph explorer → 3D network → Timeline**, move to **6 April**, and select **Aster Bank / BW-101**. Point out the green incoming ₹12 lakh, red outgoing ₹11 lakh, and green return of ₹9.5 lakh. Locate `BW-W03` between Tern and Meridian. Use the bank wire report for exact seconds. Show **Quality → Bank statement** for the independently printed Aster balance and date-only view. The statement shows the opening ₹80,000, debits ₹11.4 lakh, credits ₹21.7 lakh and closing ₹11.1 lakh. Keep it as evidence, since projecting it again would risk treating overlapping wire references as additional movements.
4. **Show the calls separately (1½ minutes).** Open **Quality → Open call report explorer** and pick 6 April on its timeline. Compare 09:05 with the 09:12 wire, 09:33 with 09:39, and 10:10 with 10:18. The direction of the call and the direction of the next bank transfer are separately recorded. Use the printed directory to read the five demo lines. Call records are available in their dedicated explorer.
5. **Resolve the signing-name ambiguity (1 minute).** Open **Resolution**, compare the pending BW-31 mention against both Devika Sen records, and open the court exhibit. BW01 is supported by the filed identifier. BW09 is separately listed as the inspection witness. Review only during the presentation or leave both pending to preserve the exercise.
6. **Explain the model output (1 minute).** Use **Run case analysis** to open dossiers and review findings. The wire loop `BW-W02 → BW-W03 → BW-W04` is an ordered graph finding. Isolation Forest ranks unusual transaction amounts and hours in this case. Use the separate high-value pump purchase to show why amount alone needs corroboration. The scan uses OCR, and legal NER proposes names and roles for review.
7. **Close (1 minute).** “The records support investigating a certificate mismatch, an ordered return route, and close call timing. The next question is whether the four serials ever reached their destination. We would ask for the signed inward receipt, inspection evidence for those serials, and the account and contact records that can confirm who controlled the relevant accounts and lines.”

## Evidence pack

| Exhibit | Upload route | Key evidence |
| --- | --- | --- |
| 01 · Scanned FIR | FIR/document intake | 6 April inspection, meeting, ₹12 lakh milestone discrepancy. |
| 02 · Wire register | Wire report preview and import | 13 timed INR transfers including the loop and separate large pump control. |
| 03 · Bank statement | Bank statement, DMY, INR, evidence destination | 8 rows with printed dates and 7 adjacent balance checks. |
| 04 · Scanned call detail report | Call report preview and import, timezone `+05:30` | 12 OCR rows, 5 numbered endpoints and printed local times. |
| 05 · Interim court order | Court-document intake | Hearing time, preservation decision, separate identities and pump reference. |
| 06 · Certified exhibit index | Structured narrative | Scoped identities and three documentary index entries. |
| 07 · Gate and dispatch annex | FIR/document intake | The serial gap, two timed place references and the contact directory. |

The case is reproducible from `build_case.py` using the project virtualenv. Running it without arguments creates the exhibits and rehearses review in a temporary ledger. The optional `--load-live` option imports into a fresh local case and saves the five map matches. The presentation version leaves the identity and lead decisions available for review. Never dial sample numbers.
