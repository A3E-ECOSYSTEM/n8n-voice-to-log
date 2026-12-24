// Sends Twilio-shaped messages to a running n8n and checks what reached the sheets and the phones.
import { start, state } from "./standins.mjs";
const HOOK = process.env.HOOK || "http://127.0.0.1:5699/webhook/voice-to-log", M = "http://127.0.0.1:5700";
const srv = await start();
const send = (f) => fetch(HOOK, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ To: "+15558000", NumMedia: "0", Body: "", ...f }) });
const voice = (sid, from, file, to) => send({ MessageSid: sid, From: from, ...(to ? { To: to } : {}), NumMedia: "1", MediaUrl0: M + "/media/" + file, MediaContentType0: "audio/ogg" });
const until = async (f, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const quiet = (ms = 2500) => new Promise((r) => setTimeout(r, ms));
const log = (s) => state.sheets[s]?.["Daily Logs"] || [];
let pass = 0, fail = 0;
const check = (name, ok, got) => { ok ? pass++ : fail++; console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  got: " + JSON.stringify(got))); };

let t0 = Date.now();
await voice("SM1", "whatsapp:+15550001", "ridge1", "whatsapp:+15558000");
await until(() => state.sent.length >= 2);
check("voice note becomes one row in that company's sheet", log("sheet-ridge").length === 1 && log("sheet-ridge")[0][3] === "Maple Street", log("sheet-ridge"));
check("raw transcript and audio link are kept on the row", /40 ft of flashing/.test(log("sheet-ridge")[0]?.[9]) && /ridge1$/.test(log("sheet-ridge")[0]?.[10]), log("sheet-ridge")[0]);
const conf = state.sent.find((s) => s.To === "whatsapp:+15550001");
check("foreman is answered on WhatsApp, the channel he used", conf?.From === "whatsapp:+15558000" && /Maple Street/.test(conf.Body), state.sent);
check("confirmation inside 20 seconds", Date.now() - t0 < 20000, Date.now() - t0);
check("billable extra is logged and the owner is texted", state.sheets["sheet-ridge"]["Change Orders"]?.length === 1 && state.sent.some((s) => s.To === "+15559001" && /rotten boards/.test(s.Body)), state.sent);

let sent = state.sent.length;
await send({ MessageSid: "SM2", From: "whatsapp:+15550001", To: "whatsapp:+15558000", Body: "14 ft not 40" });
await until(() => state.sent.length > sent);
check("'14 ft not 40' corrects the same row", log("sheet-ridge").length === 1 && /^14 ft of flashing/.test(log("sheet-ridge")[0][5]), log("sheet-ridge"));
check("the fix is confirmed back", /Fixed.*14 ft/.test(state.sent.at(-1).Body), state.sent.at(-1));

sent = state.sent.length;
await voice("SM1", "whatsapp:+15550001", "ridge1", "whatsapp:+15558000"); await quiet();
check("the same message delivered twice is logged once", log("sheet-ridge").length === 1 && state.sent.length === sent, log("sheet-ridge").length);

let ai = state.calls.transcribe + state.calls.chat, dl = state.calls.media;
await voice("SM3", "+15557777", "ridge1"); await until(() => state.sent.length > sent); await quiet(1000);
check("unknown number gets the demo offer and costs no AI call", /DEMO/.test(state.sent.at(-1).Body) && state.calls.transcribe + state.calls.chat === ai && state.calls.media === dl, state.calls);

sent = state.sent.length;
await voice("SM4", "+15550002", "volt1"); await until(() => state.sent.length > sent); await quiet(1000);
check("second company writes to its own sheet only", log("sheet-volt").length === 1 && log("sheet-ridge").length === 1 && state.sent.length === sent + 1, [log("sheet-volt"), state.sent.slice(sent)]);

sent = state.sent.length; ai = state.calls.chat;
await send({ MessageSid: "SM5", From: "+15550002", NumMedia: "1", MediaUrl0: M + "/media/receipt", MediaContentType0: "image/jpeg" }); await until(() => state.sent.length > sent);
check("receipt photo with the Pro switch off is answered without AI", /Pro plan/.test(state.sent.at(-1).Body) && state.calls.chat === ai, state.sent.at(-1));

sent = state.sent.length;
await send({ MessageSid: "SM6", From: "+15550001", NumMedia: "1", MediaUrl0: M + "/media/receipt", MediaContentType0: "image/jpeg" }); await until(() => state.sent.length > sent);
const rec = state.sheets["sheet-ridge"]["Materials & Receipts"]?.[0];
check("receipt photo with the switch on fills vendor, items and total", rec?.[3] === "Home Supply" && rec?.[5] === "$48.20", rec);

sent = state.sent.length; state.failNext = 1;
await voice("SM7", "+15550001", "ridge-es"); await until(() => state.sent.length > sent);
check("Spanish note is logged in English, original kept", log("sheet-ridge")[1]?.[3] === "Pine Avenue" && /Trabajo/.test(log("sheet-ridge")[1]?.[9]), log("sheet-ridge")[1]);
check("a failed AI call is retried and nothing is lost", state.failNext === 0 && log("sheet-ridge").length === 2, log("sheet-ridge").length);

console.log("\n" + pass + " passed, " + fail + " failed");
srv.close(); process.exit(fail ? 1 : 0);
