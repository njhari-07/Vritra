# Project Breakwater

**Case ID** `DEMO-BREAKWATER`\
**Presentation** 10–12 minutes plus questions\
**Opening question** Why did a floodgate milestone release leave its contractor account and partly return through two other accounts?

## Where the story comes from

The public 1MDB record describes money raised for a state development fund that was diverted through shell companies. A U.S. jury convicted Roger Ng in April 2022, and he was sentenced in March 2023. The public case supplies the investigative pattern for this exercise. [U.S. Department of Justice case record](https://www.justice.gov/criminal/criminal-fraud/fcpa/cases/ng-chong-hwa) · [Indictment and charging allegations](https://www.justice.gov/criminal/criminal-fraud/file/1231341/dl?inline=)

Breakwater takes place in a fictional infrastructure procurement project in India. The parties, records, amounts, identifiers and hearing are invented for this demonstration. In the scenario, a site engineer notices two versions of a delivery certificate for floodgate actuators. One version released Milestone 2 funds. The installation log records fewer units. The authority asks for the originals and related bank and call records to be preserved. The later interim hearing preserves the evidence while the discrepancies are investigated.

## Source packet

| Exhibit | Information it contributes |
| --- | --- |
| [01 · Scanned FIR](output/pdf/01-fir-floodgate-milestone.pdf) | The delivery discrepancy, a reported meeting in Bengaluru, and a storage description whose position remains unresolved. |
| [02 · Interbank wire register](output/pdf/02-bank-wire-register.pdf) | Thirteen transfers with sender, receiver, reference and offset-aware timestamp. Contains the route, routine payments and the control payment. |
| [03 · BW-101 bank statement](output/pdf/03-north-quay-bank-statement.pdf) | Eight credits and debits with running balances. Its references corroborate the initial release, outgoing wire and return credit. |
| [04 · Scanned call detail report](output/pdf/04-call-detail-report.pdf) | Four calls, their direction, local times and durations. The subscriber identities are unverified. |
| [05 · Interim court order](output/pdf/05-court-preservation-order.pdf) | Party and witness roles, the custody exhibit linking BW-31 to BW01, preservation directions, and documentation for the separate pump payment. |
| [06 · Certified exhibit register](06-certified-exhibit-register.json) | Three exhibit entries in MAHA's supported narrative format. They record two distinct Devika Sen identities and a third occurrence from custody exhibit BW-31. |

## Cue sheet for the live walkthrough

Unlock [VRITRA](http://127.0.0.1:5173/app) with your usual investigator token and select **DEMO-BREAKWATER**. The local case is preloaded with the six exhibits. Identity decisions, place confirmation and lead review are left for the presenter. The [verified results](verified-results.json) and [rehearsal report](rehearsal-report.json) are from a separate rehearsal ledger.

| Time | What to do | What to say |
| --- | --- | --- |
| 0:00–1:00 | Show the complaint in **Quality**, open a source passage and select **View source page**. | “The FIR starts an inquiry into a discrepancy. This was a scanned page. The app recorded local OCR and gives me the original page to check it.” |
| 1:00–2:00 | In **Import records**, select exhibit 03, choose INR and day-first dates, then **Preview transactions**. Go back to **Quality** and open the saved statement. | “The review shows eight rows and seven adjacent balance checks. The printed summary gives five debits and three credits. The preview lets me inspect the extraction before saving.” |
| 2:00–3:15 | Select **Open 3D money flow** on the North Quay statement. Compare the direction of the RTGS group and the smaller Tern Parts movements. Pick a row and re-check it against the original. | “This is one account's view. Green is money in and red is money out. A bank narration or grouped payment channel alone cannot identify a counterparty. I corroborate wire parties from the interbank register.” |
| 3:15–4:15 | In **Quality**, open the call report explorer. Walk the time slider through 09:05, 09:33 and 10:10 IST. Open an original row. | “The first three calls occur before the three corresponding wire times. That makes the calls worth reviewing. The record gives a direction, time and duration, with no call content or verified subscriber attribution.” |
| 4:15–5:40 | Review a legal mention in the judgment import under **Quality**. Open the PDF and approve a mention only after checking the words and label. In **Resolution**, expand **Devika Sen**. | “The two people share a name. Document 1 is director BW01, and Document 2 is inspection witness BW09. Document 3 is the BW-31 custody record. The court exhibit expressly ties BW-31 to BW01. I can accept the Document 1 ↔ 3 match and reject Document 2 ↔ 3 with a reason.” |
| 5:40–6:40 | In **Timeline → Places from documents**, select **Find place matches** for Bengaluru and confirm the area result. Leave the storage description unresolved. | “The FIR reports a meeting in Bengaluru. The source supplies a city, so the pin is an area reference. The storage description gives too little location detail.” |
| 6:40–8:50 | Select **Run case analysis**. Open **Graph explorer → 3D network → Timeline**, then move into **6 Apr 2026**. Read the floor timestamps and follow the gold arrows. Select the Aster account or the other wire-side accounts for connected records. | “This graph draws from the interbank register. The bright date frame marks the day I am inside. Each timed event shares its floor position with its marker. The arrows point from the sending to the receiving account. The wire records show an ordered return route.” |
| 8:50–10:30 | Open **Connections**, **Dossiers** and **Flagged behavior**. Review the cycle and give a reason such as “Exhibit 02, references BW-W02 through BW-W04, establishes the ordered account route.” Show the separate pump payment alert. | “Centrality describes position in the recorded network. The anomaly model also picked up a documented pump purchase. I look at supporting evidence before deciding whether a flag is relevant.” |
| 10:30–11:30 | Open **Audit**, then use **Export report**. Close with the next evidence request. | “The report preserves source references and recorded reviews. I'd request the signed delivery originals, verified subscriber assignments, and bank authorization or account-control records to test the competing explanations.” |

In the 3D statement explorer, confirm the account owner as **Devika Sen** and select the matching director record if the owner control is shown. Use the register and exhibit 05 to distinguish BW01 from BW09. Statement owner confirmation and the case-wide wire graph use separate account representations. Exhibit references are the manual bridge for this demonstration.

## Answer key for the money trail

All times below are from the wire register for **6 April 2026, IST**.

| Time | Reference | Direction | Amount (INR) |
| --- | --- | --- | ---: |
| 09:00 | BW-W01 | Civic Test GRANT-01 → Aster BW-101 | 1,200,000 |
| 09:12 | BW-W02 | Aster BW-101 → Tern BW-202 | 1,100,000 |
| 09:39 | BW-W03 | Tern BW-202 → Meridian BW-303 | 1,030,000 |
| 10:18 | BW-W04 | Meridian BW-303 → Aster BW-101 | 950,000 |

The loop starts at **BW-W02**, after the initial release. The amounts differ. The records establish the order and direction of the transfers, while exact reuse of the same funds requires further evidence. Match BW-W01, BW-W02 and BW-W04 against the statement. The statement contains dates only. Use the wire timestamps to explain the within-day sequence.

The statement opens at **INR 80,000**, records **INR 2,170,000** in credits and **INR 1,140,000** in debits, and closes at **INR 1,110,000**. The rehearsal matched the printed debit/credit counts and totals and reopened a saved row to compare it with the source.

**BW-CONTROL** is the INR 1,250,000 pump payment on 8 April. The interim court exhibit refers to its acceptance note. It was flagged in the rehearsal even though the packet supplies an ordinary explanation and the transfer lies outside the loop. Use it as the control when explaining manual review.

## Explain the models in plain language

- **OCR and entity extraction.** Tesseract reads scanned pages locally. The general English spaCy pipeline extracts names and places. The optional pretrained legal pipeline produces reviewable judgment mentions. Document and row geometry link outputs back to the source.
- **Entity resolution.** MAHA compares normalized names and suggests candidates. It blocks a direct match between conflicting authoritative IDs. The BW-31 court reference supports a reviewer decision in this case. The candidate similarity percentage measures the names.
- **Graph analysis.** NetworkX computes centrality and communities. The fund-flow rule searches for chronologically ordered same-currency paths. An analyst can follow each transfer back to its source row.
- **Anomaly ranking.** Isolation Forest fits and scores the eligible rows in this case, using amount and time features for timestamped transfers. BW-CONTROL is a useful example of a legitimate outlier. Running analysis produces a case analysis record and evidence-linked dossiers.
- **Organizer outcome.** The fresh case returned dossiers and a financial route. Organizer scoring in the current workspace is scoped to the bundled Exchange sample. Present BW01 as a person whose links merit evidence review, with a documented witness of the same name kept separate.

## Rehearse from an empty case

To demonstrate upload from scratch in the UI, create a second case and upload these files in exhibit order. In a copy of exhibit 06, change `case_id` in all three entries to your new case ID. For the two reports, preview and save the reviewed rows. Use `+05:30` for the call report. Save the bank statement as **statement evidence** and use the wire register as the main graph's financial source.

The included [generator and rehearsal script](build_case.py) uses the MAHA checkout's Python environment and an isolated SQLite ledger by default. It can regenerate the PDFs and write a fresh verification report. Keep the packet in `data/demo_cases/demo-breakwater` when running the script.
