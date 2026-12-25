# Voice to Log: n8n workflow for construction crews

A foreman sends a voice note or a receipt photo by SMS, MMS or WhatsApp. The workflow turns it into a row in that
company's own Google Sheet, texts him a confirmation, and tells the owner about billable extras. One workflow serves
every company: a new client is a new row in the registry.

![The workflow in n8n](docs/workflow.png)

**Want this running for your crews?** A3E Ecosystem Inc. sets it up in your own accounts for a fixed price, from C$1,000 in 10 business days: [automation builds](https://a3eecosystem.com/automation-builder.html?utm_source=github&utm_medium=readme&utm_campaign=voice-to-log).

## What it does

| Message | Result |
|---|---|
| Voice note | Transcribed, translated from Spanish when the company has that switched on, split into job, crew, materials, delays and extras, saved to Daily Logs with the raw transcript and audio link |
| Billable extra in a note | Row in Change Orders and a text to the owner |
| "14 ft not 40" | Corrects the foreman's last row and confirms the fix |
| Receipt photo | Vendor, items and total saved to Materials & Receipts |
| Unknown number | Demo offer. No download and no AI call, so it costs nothing |
| Same message delivered twice | Logged once |

Replies go back on the channel the person used. Every outside call is tried up to three times.

## Run it on your machine

You need Node 20.19 or newer and n8n. No accounts or keys: `test/standins.mjs` plays Airtable, OpenAI, Google Sheets and
Twilio, using the same URL and body shapes as the real services.

```
powershell -File test/start-n8n.ps1     # separate n8n on port 5699
node test/run.mjs                       # 14 checks, in a second window
```

The 14 checks send Twilio-shaped messages to a running n8n and read what reached the sheets and the phones. Tested on
n8n 2.50.19. The workflow is real; the transcripts and AI answers in the test come from the stand-ins.

## Connect it to real accounts

1. Import `workflow/voice-to-log.json`.
2. In **Settings**, change the four addresses to Airtable, OpenAI, Google Sheets and Twilio.
3. On the HTTP nodes, choose your own credentials for each service. Keys stay in n8n's credential store.
4. Create the Airtable table `Companies` with: Phone, Company, Owner Phone, Google Sheet ID, Photo/Receipt Scanner, Spanish-to-English.
5. Give each company a Google Sheet with the tabs Daily Logs, Materials & Receipts and Change Orders.
6. Point the Twilio number's incoming message webhook at the workflow address.

`build.mjs` writes the workflow file, so every change shows up as a readable diff.

Copyright A3E Ecosystem Inc.
