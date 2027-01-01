import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { EncryptJWT, jwtDecrypt } from "jose";
import { z } from "zod";
import { stages } from "./recruitment";

export const providers = ["gmail","outlook"] as const;
type Provider = typeof providers[number];
export function mailConfig(provider: string) {
  const gmail = provider === "gmail";
  if (!gmail && provider !== "outlook") return null;
  const id = gmail ? process.env.GOOGLE_CLIENT_ID : process.env.MICROSOFT_CLIENT_ID;
  const secret = gmail ? process.env.GOOGLE_CLIENT_SECRET : process.env.MICROSOFT_CLIENT_SECRET;
  const origin = process.env.APP_URL;
  if (!id || !secret || !origin || !URL.canParse(origin)) return null;
  const url = new URL(origin);
  if (origin !== url.origin || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost","127.0.0.1"].includes(url.hostname)))) return null;
  const ms = "https://login.microsoftonline.com/common/oauth2/v2.0/";
  return { origin, id, secret, callback: origin + "/api/mail/" + provider, gmail,
    authorize: gmail ? "https://accounts.google.com/o/oauth2/v2/auth" : ms + "authorize",
    token: gmail ? "https://oauth2.googleapis.com/token" : ms + "token",
    scope: gmail ? "https://www.googleapis.com/auth/gmail.metadata" : "https://graph.microsoft.com/Mail.ReadBasic" };
}
type Config = NonNullable<ReturnType<typeof mailConfig>>;

function key() {
  if (!process.env.AUTH_SECRET) throw new Error("Missing session secret");
  return createHash("sha256").update("mail:v1:" + process.env.AUTH_SECRET).digest();
}

export function seal(user: string, purpose: string, data: unknown, expires: number | string = "10m") {
  return new EncryptJWT({ data }).setProtectedHeader({alg:"dir",enc:"A256GCM"})
    .setSubject(user).setAudience(purpose).setIssuedAt().setExpirationTime(expires).encrypt(key());
}

export async function openEnvelope(user: string, purpose: string, value?: string) {
  if (!value) return null;
  try {
    const {payload} = await jwtDecrypt(value, key(), {subject: user, audience: purpose, requiredClaims:["exp"]});
    return { data: payload.data, expires: payload.exp! };
  } catch { return null; }
}

export async function unseal(user: string, purpose: string, value?: string) {
  return (await openEnvelope(user,purpose,value))?.data ?? null;
}

export function startImport(config: Config) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({client_id:config.id, redirect_uri:config.callback, response_type:"code",
    scope:config.scope, state, code_challenge_method:"S256",
    code_challenge:createHash("sha256").update(verifier).digest("base64url")});
  return {url:config.authorize + "?" + query, data:{state,verifier}};
}

type Header = { subject: string; from: string; date: string };
export async function recentHeaders(config: Config, code: string, verifier: string, request = fetch): Promise<Header[]> {
  const options = { signal: AbortSignal.timeout(20000), cache:"no-store", redirect:"error" } as const;
  const res = await request(config.token, {...options,method:"POST",body:new URLSearchParams({
    client_id:config.id, client_secret:config.secret, redirect_uri:config.callback, code, code_verifier:verifier, grant_type:"authorization_code",
  })});
  if (!res.ok) throw new Error("Authorization failed");
  const token = z.string().min(1).parse((await res.json()).access_token);
  async function get(url: string) {
    const r = await request(url, {...options, headers:{Authorization:"Bearer " + token}});
    if (!r.ok) throw new Error("Inbox unavailable");
    return r.json();
  }
  if (!config.gmail) {
    const body = await get("https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$top=20&$select=subject,from,receivedDateTime&$orderby=receivedDateTime%20desc");
    return z.array(z.object({subject:z.string().nullish(),receivedDateTime:z.string(),from:z.object({
      emailAddress:z.object({name:z.string().nullish(),address:z.string().nullish()})}).nullish()})).parse(body.value)
      .map(m => ({subject:m.subject ?? "",date:m.receivedDateTime,from:[m.from?.emailAddress.name,m.from?.emailAddress.address].join(" ")}));
  }
  const base = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
  const list = await get(base + "?labelIds=INBOX&maxResults=20");
  const messages = z.array(z.object({id:z.string().regex(/^[a-z0-9_-]+$/i)})).max(20).parse(list.messages ?? []);
  const headers: Header[] = [];
  for (let i=0;i<messages.length;i+=4) {
    headers.push(...await Promise.all(messages.slice(i,i+4).map(async m => {
      const item = await get(base + "/" + m.id + "?format=metadata&metadataHeaders=Subject&metadataHeaders=From");
      const fields = z.array(z.object({name:z.string(),value:z.string()})).parse(item.payload.headers ?? []);
      const field = (name:string) => fields.find(h => h.name.toLowerCase() === name)?.value ?? "";
      return {subject:field("subject"),from:field("from"),date:new Date(Number(item.internalDate)).toISOString()};
    })));
  }
  return headers;
}

export type Application = {id:number; company:string; title:string; submitted_at:string};
const words = (s:string) => " " + s.toLowerCase().replace(/[^\p{L}\d]+/gu," ").trim() + " ";
export const replySchema = z.array(z.object({id:z.number().int(),subject:z.string(),date:z.string(),provider:z.enum(providers),stage:z.enum(stages)}));

export function findReplies(headers: Header[], apps: Application[], provider: Provider) {
  const seen = new Set<number>();
  const result: z.infer<typeof replySchema> = [];
  for (const h of headers) {
    const text = words(h.from + " " + h.subject);
    if (!/\b(interview|screening|offer|rejection|unsuccessful|application|recruitment|next steps|ansökan|intervju|slutintervju|rekrytering|erbjudande|anställningserbjudande|avslag)\b/i.test(h.subject)) continue;
    const matches = apps.filter(a => {
      const name = words(a.company.replace(/\s+(ab|inc\.?|ltd|llc|gmbh)$/i,""));
      return name.trim().length >= 3 && text.includes(name) && Date.parse(h.date) >= Date.parse(a.submitted_at);
    });
    const exact = matches.filter(a => words(h.subject).includes(words(a.title)));
    const candidates = exact.length ? exact : matches;
    if (candidates.length !== 1 || seen.has(candidates[0].id)) continue;
    const id = candidates[0].id;
    const stage = /rejection|unsuccessful|avslag/i.test(h.subject) ? "Rejected" :
      /job offer|anställningserbjudande/i.test(h.subject) ? "Offer" :
      /final interview|slutintervju/i.test(h.subject) ? "Final interview" :
      /technical interview|teknisk intervju/i.test(h.subject) ? "Technical interview" :
      /screening|phone interview/i.test(h.subject) ? "Screening" : "Recruiter reply";
    const item: z.infer<typeof replySchema>[number] = {id,stage,subject:h.subject.slice(0,120),date:h.date.slice(0,10),provider};
    if (Buffer.byteLength(JSON.stringify([...result,item])) > 2100) break;
    result.push(item);
    seen.add(id);
  }
  return result;
}
