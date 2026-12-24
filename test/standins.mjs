// Local stand-ins for Airtable, OpenAI, Google Sheets and Twilio. Same URL and body shapes as the real services.
import http from "node:http";
const crew = (o) => ({ "Photo/Receipt Scanner": true, "Spanish-to-English": true, ...o });
export const companies = {
  "+15550001": crew({ Company: "Ridge Roofing", "Owner Phone": "+15559001", "Google Sheet ID": "sheet-ridge" }),
  "+15550002": crew({ Company: "Volt Electric", "Owner Phone": "+15559002", "Google Sheet ID": "sheet-volt", "Photo/Receipt Scanner": false }),
};
export const state = { sheets: {}, sent: [], calls: { transcribe: 0, chat: 0, media: 0 }, prompts: [], failNext: 0 };
export const media = {
  "/media/ridge1": "Job is Maple Street. Crew Tom 8 hours, Luis 8 hours. Used 40 ft of flashing. Extra: replaced 3 rotten boards, 2 hours.",
  "/media/volt1": "Job is Oak Plaza. Crew Dana 6 hours. Used 2 breaker panels.",
  "/media/ridge-es": "ES:Trabajo en Pine Avenue. Equipo Luis 7 horas. Usamos 12 paquetes de tejas.",
  "/media/receipt": "RECEIPT Home Supply | 12 boxes screws | $48.20",
};
const spanish = { "ES:Trabajo en Pine Avenue. Equipo Luis 7 horas. Usamos 12 paquetes de tejas.": "Job is Pine Avenue. Crew Luis 7 hours. Used 12 bundles of shingles." };
const pick = (t, re) => (t.match(re) || [, ""])[1].trim();
function model(body) {
  const user = body.messages[1].content;
  if (Array.isArray(user)) {
    const raw = Buffer.from(user[0].image_url.url.split(",")[1], "base64").toString();
    const [vendor, items, total] = raw.replace("RECEIPT ", "").split(" | ");
    return { vendor, items, total };
  }
  if (user.startsWith("{")) {
    const { log, correction } = JSON.parse(user);
    const m = correction.match(/(\S+)(?:\s+\w+)?\s+not\s+(\S+)/);
    return m ? Object.fromEntries(Object.entries(log).map(([k, v]) => [k, v.replace(new RegExp("\\b" + m[2] + "\\b"), m[1])])) : log;
  }
  const t = spanish[user] && /English/.test(body.messages[0].content) ? spanish[user] : user;
  const job = pick(t, /Job is ([^.]+)/), extras = pick(t, /Extra: ([^.]+)/);
  return { job, crew: pick(t, /Crew ([^.]+)/), materials: pick(t, /Used ([^.]+)/), delays: "", extras, ownerDraft: job ? "Today we worked at " + job + "." : "" };
}
export function start(port = 5700) {
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks), u = new URL(req.url, "http://x"), p = decodeURIComponent(u.pathname);
      const json = (o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
      if (media[p]) { state.calls.media++; res.writeHead(200, { "content-type": p.includes("receipt") ? "image/jpeg" : "audio/ogg", "content-length": Buffer.byteLength(media[p]) }); return res.end(media[p]); }
      if (p.startsWith("/airtable/")) {
        const phone = (u.searchParams.get("filterByFormula") || "").match(/'([^']+)'/)?.[1];
        return json({ records: companies[phone] ? [{ id: "rec1", fields: { Phone: phone, ...companies[phone] } }] : [] });
      }
      if (p.startsWith("/openai/")) {
        if (state.failNext > 0) { state.failNext--; return json({ error: "busy" }, 503); }
        if (p.endsWith("/transcriptions")) {
          state.calls.transcribe++;
          const s = raw.toString();
          return json({ text: Object.values(media).find((m) => s.includes(m)) || "" });
        }
        state.calls.chat++;
        const body = JSON.parse(raw); state.prompts.push(body);
        return json({ choices: [{ message: { content: JSON.stringify(model(body)) } }] });
      }
      if (p.startsWith("/sheets/")) {
        const m = p.match(/spreadsheets\/([^/]+)\/values\/([^!]+)!([^:]+)/), tab = ((state.sheets[m[1]] ??= {})[m[2]] ??= []);
        if (req.method === "GET") return json({ values: tab });
        const values = JSON.parse(raw).values;
        if (req.method === "PUT") tab[Number(m[3].slice(1)) - 2] = values[0]; else tab.push(...values);
        return json({ updates: { updatedRows: 1 } });
      }
      if (p.startsWith("/twilio/")) { state.sent.push(Object.fromEntries(new URLSearchParams(raw.toString()))); return json({ sid: "SM" + state.sent.length }, 201); }
      json({ error: "no route " + p }, 404);
    });
  });
  return new Promise((r) => srv.listen(port, "127.0.0.1", () => r(srv)));
}
