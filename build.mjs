// Builds workflow/voice-to-log.json. Edit the flow here or in the n8n editor, whichever you prefer.
import fs from "node:fs";
const nodes = [], connections = {};
let n = 0;
const add = (name, type, typeVersion, parameters, pos, extra = {}) => {
  nodes.push({ id: "n" + String(++n).padStart(2, "0"), name, type: "n8n-nodes-base." + type, typeVersion, position: pos, parameters, ...extra });
  return name;
};
const link = (from, to, out = 0) => {
  const m = ((connections[from] ??= { main: [] }).main);
  while (m.length <= out) m.push([]);
  m[out].push({ node: to, type: "main", index: 0 });
};
const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 1000 };
const code = (name, js, pos) => add(name, "code", 2, { mode: "runOnceForAllItems", jsCode: js.trim() }, pos);
const post = (name, url, jsonBody, pos, method = "POST") =>
  add(name, "httpRequest", 4.2, { method, url, sendBody: true, specifyBody: "json", jsonBody, options: {} }, pos, RETRY);
const text = (name, to, body, pos) =>
  add(name, "httpRequest", 4.2, {
    method: "POST", url: "={{ $('Settings').first().json.twilio }}/Messages.json",
    sendBody: true, contentType: "form-urlencoded",
    bodyParameters: { parameters: [
      { name: "To", value: to },
      { name: "From", value: "={{ $('Read message').first().json.replyFrom }}" },
      { name: "Body", value: body } ] }, options: {} }, pos, RETRY);

add("Twilio message in", "webhook", 2, { httpMethod: "POST", path: "voice-to-log", responseMode: "onReceived", options: { responseData: "<Response></Response>" } }, [0, 300], { webhookId: "voice-to-log" });
add("Settings", "set", 3.4, { mode: "raw", includeOtherFields: true, options: {}, jsonOutput: JSON.stringify({
  airtable: "http://127.0.0.1:5700/airtable/v0/appDEMO", openai: "http://127.0.0.1:5700/openai/v1",
  sheets: "http://127.0.0.1:5700/sheets/v4/spreadsheets", twilio: "http://127.0.0.1:5700/twilio/2010-04-01/Accounts/ACdemo",
  demoReply: "This number is for registered crews. Reply DEMO to see how it works." }, null, 2) }, [200, 300]);
code("Read message", `
const b = $json.body;
const whatsapp = String(b.From).startsWith('whatsapp:');
const type = String(b.MediaContentType0 || '');
const kind = Number(b.NumMedia || 0) === 0 ? 'text' : type.startsWith('audio/') ? 'voice' : type.startsWith('image/') ? 'photo' : 'other';
return [{ json: { sid: b.MessageSid, phone: String(b.From).replace('whatsapp:', ''), channel: whatsapp ? 'whatsapp' : 'sms',
  replyTo: b.From, replyFrom: b.To, text: String(b.Body || '').trim(), kind, mediaUrl: b.MediaUrl0 || '' } }];
`, [400, 300]);
add("Look up sender", "httpRequest", 4.2, { url: "={{ $('Settings').first().json.airtable }}/Companies", sendQuery: true,
  queryParameters: { parameters: [{ name: "filterByFormula", value: "={Phone}='{{ $json.phone }}'" }] }, options: {} }, [600, 300], RETRY);
add("Registered?", "if", 2.2, { conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 }, combinator: "and",
  conditions: [{ id: "c1", leftValue: "={{ $json.records.length }}", rightValue: 0, operator: { type: "number", operation: "gt" } }] }, options: {} }, [800, 300]);
text("Send demo offer", "={{ $('Read message').first().json.replyTo }}", "={{ $('Settings').first().json.demoReply }}", [1000, 480]);
add("Read company log", "httpRequest", 4.2, { url: "={{ $('Settings').first().json.sheets }}/{{ $json.records[0].fields['Google Sheet ID'] }}/values/{{ encodeURIComponent('Daily Logs!A2:K') }}", options: {} }, [1000, 200], RETRY);
code("Choose path", `
const m = $('Read message').first().json;
const c = $('Look up sender').first().json.records[0].fields;
const rows = $json.values || [];
let last = -1;
rows.forEach((r, i) => { if (r[1] === m.phone) last = i; });
let route = m.kind, reply = '';
if (rows.some((r) => r[0] === m.sid)) route = 'duplicate';
else if (m.kind === 'photo' && !c['Photo/Receipt Scanner']) { route = 'reply'; reply = 'Receipt photos are part of the Pro plan. Send a voice note and it will be logged.'; }
else if (m.kind === 'text' && last >= 0) route = 'fix';
else if (m.kind === 'text' || m.kind === 'other') { route = 'reply'; reply = 'Send a 30 to 60 second voice note at the end of your shift and it will be logged.'; }
return [{ json: { ...m, company: c, route, reply, lastRow: last >= 0 ? rows[last] : null, lastRowNumber: last + 2 } }];
`, [1200, 200]);
const rule = (v) => ({ outputKey: v, renameOutput: true, conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 }, combinator: "and",
  conditions: [{ id: v, leftValue: "={{ $json.route }}", rightValue: v, operator: { type: "string", operation: "equals" } }] } });
add("Route", "switch", 3.2, { rules: { values: ["voice", "photo", "fix", "reply"].map(rule) }, options: {} }, [1400, 200]);

// Voice note
add("Download audio", "httpRequest", 4.2, { url: "={{ $json.mediaUrl }}", options: { response: { response: { responseFormat: "file" } } } }, [1640, -120], RETRY);
add("Transcribe", "httpRequest", 4.2, { method: "POST", url: "={{ $('Settings').first().json.openai }}/audio/transcriptions", sendBody: true, contentType: "multipart-form-data",
  bodyParameters: { parameters: [{ parameterType: "formBinaryData", name: "file", inputDataFieldName: "data" }, { name: "model", value: "gpt-4o-mini-transcribe" }] }, options: {} }, [1840, -120], RETRY);
const FIELDS = ["job", "crew", "materials", "delays", "extras", "ownerDraft"];
// n8n ends an expression at the first "}}", so nested braces are spaced out.
const inline = (o) => JSON.stringify(o).replace(/}(?=})/g, "} ");
const schema = (props) => ({ type: "json_schema", json_schema: { name: "log", strict: true, schema: { type: "object", additionalProperties: false, required: props, properties: Object.fromEntries(props.map((p) => [p, { type: "string" }])) } } });
post("Extract job details", "={{ $('Settings').first().json.openai }}/chat/completions", `={{ JSON.stringify({ model: 'gpt-4.1-mini', response_format: ${inline(schema(FIELDS))}, messages: [
  { role: 'system', content: 'Turn a foreman voice note into a daily log. ' + ($('Choose path').first().json.company['Spanish-to-English'] ? 'Write every field in English. ' : 'Keep the language of the note. ') + 'Leave a field empty when the note does not say it. Never guess a number.' },
  { role: 'user', content: $json.text } ] }) }}`, [2040, -120]);
code("Build log row", `
const p = $('Choose path').first().json;
const x = JSON.parse($json.choices[0].message.content);
const t = $('Transcribe').first().json.text;
const row = [p.sid, p.phone, new Date().toISOString().slice(0, 10), x.job, x.crew, x.materials, x.delays, x.extras, x.ownerDraft, t, p.mediaUrl];
const confirm = ['Logged: ' + (x.job || 'job name missing'), x.crew && 'Crew: ' + x.crew, x.materials && 'Materials: ' + x.materials, x.extras && 'Extra: ' + x.extras, 'Reply with any correction.'].filter(Boolean).join('\\n');
return [{ json: { ...p, x, row, confirm } }];
`, [2240, -120]);
post("Save to Daily Logs", "={{ $('Settings').first().json.sheets }}/{{ $json.company['Google Sheet ID'] }}/values/{{ encodeURIComponent('Daily Logs!A:K') }}:append?valueInputOption=RAW", "={{ JSON.stringify({ values: [$json.row] }) }}", [2440, -120]);
text("Confirm to foreman", "={{ $('Build log row').first().json.replyTo }}", "={{ $('Build log row').first().json.confirm }}", [2660, -220]);
add("Billable extra?", "if", 2.2, { conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 }, combinator: "and",
  conditions: [{ id: "c2", leftValue: "={{ $('Build log row').first().json.x.extras }}", rightValue: "", operator: { type: "string", operation: "notEmpty", singleValue: true } }] }, options: {} }, [2660, -40]);
post("Save to Change Orders", "={{ $('Settings').first().json.sheets }}/{{ $('Build log row').first().json.company['Google Sheet ID'] }}/values/{{ encodeURIComponent('Change Orders!A:F') }}:append?valueInputOption=RAW",
  "={{ JSON.stringify({ values: [[$('Build log row').first().json.sid, $('Build log row').first().json.row[2], $('Build log row').first().json.x.job, $('Build log row').first().json.x.extras, 'open', '']] }) }}", [2880, -60]);
text("Alert owner", "={{ $('Build log row').first().json.company['Owner Phone'] }}", "=Billable extra on {{ $('Build log row').first().json.x.job }}: {{ $('Build log row').first().json.x.extras }}", [3100, -60]);

// Receipt photo
add("Download photo", "httpRequest", 4.2, { url: "={{ $json.mediaUrl }}", options: { response: { response: { responseFormat: "file" } } } }, [1640, 120], RETRY);
add("Photo to text", "extractFromFile", 1, { operation: "binaryToPropery", destinationKey: "b64", options: {} }, [1840, 120]);
post("Read receipt", "={{ $('Settings').first().json.openai }}/chat/completions", `={{ JSON.stringify({ model: 'gpt-4.1-mini', response_format: ${inline(schema(["vendor", "items", "total"]))}, messages: [
  { role: 'system', content: 'Read the receipt. Leave a field empty when it cannot be read.' },
  { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + $json.b64 } }] } ] }) }}`, [2040, 120]);
code("Build receipt row", `
const p = $('Choose path').first().json;
const x = JSON.parse($json.choices[0].message.content);
return [{ json: { ...p, row: [p.sid, p.phone, new Date().toISOString().slice(0, 10), x.vendor, x.items, x.total, p.mediaUrl], confirm: 'Receipt logged: ' + x.vendor + ', ' + x.total } }];
`, [2240, 120]);
post("Save to Materials", "={{ $('Settings').first().json.sheets }}/{{ $json.company['Google Sheet ID'] }}/values/{{ encodeURIComponent('Materials & Receipts!A:G') }}:append?valueInputOption=RAW", "={{ JSON.stringify({ values: [$json.row] }) }}", [2440, 120]);
text("Confirm receipt", "={{ $('Build receipt row').first().json.replyTo }}", "={{ $('Build receipt row').first().json.confirm }}", [2660, 120]);

// Correction by text
post("Read correction", "={{ $('Settings').first().json.openai }}/chat/completions", `={{ JSON.stringify({ model: 'gpt-4.1-mini', response_format: ${inline(schema(FIELDS))}, messages: [
  { role: 'system', content: 'Apply the correction to the log. Return every field, and change only what the correction names.' },
  { role: 'user', content: JSON.stringify({ log: { job: $json.lastRow[3], crew: $json.lastRow[4], materials: $json.lastRow[5], delays: $json.lastRow[6], extras: $json.lastRow[7], ownerDraft: $json.lastRow[8] }, correction: $json.text }) } ] }) }}`, [1640, 320]);
code("Build corrected row", `
const p = $('Choose path').first().json;
const x = JSON.parse($json.choices[0].message.content);
const was = p.lastRow, names = ['Job', 'Crew', 'Materials', 'Delays', 'Extra', 'Homeowner draft'];
const now = [x.job, x.crew, x.materials, x.delays, x.extras, x.ownerDraft];
const changed = now.map((v, i) => (v !== (was[i + 3] || '') ? names[i] + ': ' + v : null)).filter(Boolean);
const row = [...was.slice(0, 3), ...now, (was[9] || '') + ' [Correction: ' + p.text + ']', was[10] || ''];
return [{ json: { ...p, row, confirm: changed.length ? 'Fixed. ' + changed.join('; ') : 'I could not match that to your last log. Tell me the old value and the new one, like "14 ft not 40".' } }];
`, [1840, 320]);
post("Update the row", "={{ $('Settings').first().json.sheets }}/{{ $json.company['Google Sheet ID'] }}/values/{{ encodeURIComponent('Daily Logs!A' + $json.lastRowNumber + ':K' + $json.lastRowNumber) }}?valueInputOption=RAW", "={{ JSON.stringify({ values: [$json.row] }) }}", [2040, 320], "PUT");
text("Confirm the fix", "={{ $('Build corrected row').first().json.replyTo }}", "={{ $('Build corrected row').first().json.confirm }}", [2240, 320]);

text("Send guidance", "={{ $('Choose path').first().json.replyTo }}", "={{ $('Choose path').first().json.reply }}", [1640, 500]);

const chain = (...names) => names.slice(1).forEach((x, i) => link(names[i], x));
chain("Twilio message in", "Settings", "Read message", "Look up sender", "Registered?", "Read company log", "Choose path", "Route");
link("Registered?", "Send demo offer", 1);
link("Route", "Download audio", 0); link("Route", "Download photo", 1); link("Route", "Read correction", 2); link("Route", "Send guidance", 3);
chain("Download audio", "Transcribe", "Extract job details", "Build log row", "Save to Daily Logs", "Confirm to foreman");
chain("Save to Daily Logs", "Billable extra?", "Save to Change Orders", "Alert owner");
chain("Download photo", "Photo to text", "Read receipt", "Build receipt row", "Save to Materials", "Confirm receipt");
chain("Read correction", "Build corrected row", "Update the row", "Confirm the fix");

fs.mkdirSync(new URL("./workflow/", import.meta.url), { recursive: true });
fs.writeFileSync(new URL("./workflow/voice-to-log.json", import.meta.url), JSON.stringify({ id: "voicetolog000001", name: "Voice to Log (multi-company)", nodes, connections, settings: { executionOrder: "v1" }, pinData: {}, active: false }, null, 2) + "\n");
console.log(nodes.length + " nodes written");
