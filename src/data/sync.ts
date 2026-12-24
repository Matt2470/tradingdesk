// Shared bot state on GitHub (owner, 2026-11-24: "github is working but I can't see if they are working"). GitHub's
// 15-minute schedule runs late or not at all for hours, so the PC trades the bots too whenever it is on, and both
// pass the bots' state through the repository's bot-data branch with a compare-and-swap:
//   1. fetch bot-data and note its commit S; copy the bots' files from exactly that commit;
//   2. step the bots;
//   3. push a new single commit with `--force-with-lease=bot-data:S`. If someone else (GitHub or the PC) pushed in the
//      meantime the push is refused, this run's result is thrown away and the next run starts from theirs.
// So the bots are never stepped twice from the same state and no trade is lost. Git signs in with the credentials the
// owner gave it during github-setup (Git Credential Manager); nothing is stored in the project. Paper money only.
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, renameSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { DATA } from "../config";

export const SYNC_DIR = () => process.env.TD_SYNC_DIR ?? join(DATA, "sync"); // TD_SYNC_DIR: tests only
const ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" }; // never hang waiting for a window

// Git runs as a separate process the server waits for without freezing (owner, 2026-12-02: "the interface is not
// responding fast"): the old synchronous calls, one per file, held the whole app for seconds at every check.
async function gitRaw(args: string[], input?: string, cwd = SYNC_DIR()): Promise<{ ok: boolean; out: Uint8Array; err: string }> {
  try {
    const p = Bun.spawn(["git", ...args], { cwd, env: ENV, stdin: input === undefined ? "ignore" : new TextEncoder().encode(input), stdout: "pipe", stderr: "pipe", windowsHide: true });
    // A hard 90-second limit that does not wait for the pipes: a helper git starts (the Windows credential manager) can keep
    // them open after git itself is stopped, and waiting on them froze every later check (the PC, 3 Dec 19:01 UTC to the
    // next morning: Ravi's hire waited all night).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>(r => { timer = setTimeout(() => r(null), 90_000); });
    const done = await Promise.race([Promise.all([new Response(p.stdout).arrayBuffer(), new Response(p.stderr).text(), p.exited]), late]); clearTimeout(timer);
    if (!done) { try { p.kill(9); } catch { /* already gone */ } return { ok: false, out: new Uint8Array(), err: `git ${args[0]} took longer than 90 seconds and was stopped` }; }
    const [out, err, code] = done; return { ok: code === 0, out: new Uint8Array(out), err: err.trim() };
  } catch (e) { return { ok: false, out: new Uint8Array(), err: e instanceof Error ? e.message : String(e) }; }
}
async function git(args: string[], cwd = SYNC_DIR()): Promise<{ ok: boolean; out: string; err: string }> {
  const r = await gitRaw(args, undefined, cwd); return { ok: r.ok, out: new TextDecoder().decode(r.out).trim(), err: r.err };
}

async function ensureRepo(repo: string): Promise<string | null> {
  const dir = SYNC_DIR(); mkdirSync(dir, { recursive: true });
  if (!existsSync(join(dir, ".git"))) { const i = await git(["init", "-q"]); if (!i.ok) return `git is not available: ${i.err}`; }
  if ((await git(["config", "user.name"])).out !== "TradingDesk PC") { await git(["config", "user.name", "TradingDesk PC"]); await git(["config", "user.email", "tradingdesk-owner@users.noreply.github.com"]); }
  const url = `${process.env.TD_SYNC_BASE ?? "https://github.com/"}${repo}.git`; // TD_SYNC_BASE: tests only
  if ((await git(["remote", "get-url", "origin"])).out !== url && !(await git(["remote", "set-url", "origin", url])).ok) await git(["remote", "add", "origin", url]);
  return null;
}

const BROKEN = /reference broken|cannot lock ref|unable to resolve reference|bad object|corrupt|loose object|unable to read|index\.lock|shallow\.lock|File exists|did not send all necessary objects/i;
function clearBroken(branch: string) {
  const g = join(SYNC_DIR(), ".git"); const ref = join(g, "refs", "remotes", "origin", branch);
  for (const f of [ref, ref + ".lock", join(g, "index.lock"), join(g, "shallow.lock"), join(g, "packed-refs.lock"), join(g, "HEAD.lock")]) { try { if (existsSync(f)) rmSync(f, { force: true }); } catch { /* best effort */ } }
  try { const pr = join(g, "packed-refs"); if (existsSync(pr)) { const t = readFileSync(pr, "utf8"); const keep = t.split("\n").filter(l => !l.endsWith(` refs/remotes/origin/${branch}`)).join("\n"); if (keep !== t) writeFileSync(pr, keep); } } catch { /* best effort */ }
}
async function freshCopy(repo: string): Promise<string | null> {
  const dir = SYNC_DIR(); try { if (existsSync(dir) && statSync(dir).isDirectory()) renameSync(dir, `${dir}-broken-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`); } catch (e) { return `could not set the broken copy aside: ${e instanceof Error ? e.message : String(e)}`; }
  return ensureRepo(repo);
}

/** Copy the bots' files from the newest bot-data commit. Returns that commit (the lease for the push) or an error. */
export async function syncPull(repo: string, branch: string, files: [string, string][]): Promise<{ sha: string | null; error?: string; copied: number }> {
  const bad = await ensureRepo(repo); if (bad) return { sha: null, error: bad, copied: 0 };
  const fetch = () => git(["fetch", "-q", "--depth=1", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
  let f = await fetch();
  // A broken copy repairs itself (the PC, about 17-24 Dec 2026: "reference broken" after a git call was cut off or the
  // PC lost power mid-write; it only watched for a week and the owner's hires and payouts waited). First the broken ref
  // and stale lock files go; if that is not enough the whole copy is set aside (renamed, never deleted) and fetched anew.
  if (!f.ok && BROKEN.test(f.err)) { clearBroken(branch); f = await fetch(); }
  if (!f.ok && BROKEN.test(f.err)) { const bad2 = await freshCopy(repo); if (bad2) return { sha: null, error: bad2, copied: 0 }; f = await fetch(); }
  if (!f.ok) return { sha: null, error: `fetch failed: ${f.err.slice(0, 200)}`, copied: 0 };
  const sha = (await git(["rev-parse", `refs/remotes/origin/${branch}`])).out; if (!sha) return { sha: null, error: "bot-data branch not found", copied: 0 };
  // Every file in one git process: "<id> blob <size>\n<bytes>\n" per file, "<name> missing\n" when it is not there.
  const b = await gitRaw(["cat-file", "--batch"], files.map(([path]) => `${sha}:${path}`).join("\n") + "\n"); if (!b.ok) return { sha: null, error: `read failed: ${b.err.slice(0, 200)}`, copied: 0 };
  const buf = b.out; let at = 0, copied = 0;
  for (const [, local] of files) {
    const nl = buf.indexOf(10, at); if (nl < 0) break; const head = new TextDecoder().decode(buf.subarray(at, nl)); at = nl + 1;
    const m = /^\S+ blob (\d+)$/.exec(head); if (!m) continue;
    const n = +m[1]; const body = new TextDecoder().decode(buf.subarray(at, at + n)); at += n + 1;
    mkdirSync(dirname(local), { recursive: true }); writeFileSync(local, body.trim() + "\n"); copied++;
  }
  return { sha, copied };
}

/** Publish the bots' files as one new commit, only if bot-data is still at `lease`. */
export async function syncPush(repo: string, branch: string, lease: string, files: [string, string][], extra: Record<string, string>): Promise<{ pushed: boolean; sha?: string; error?: string }> {
  const bad = await ensureRepo(repo); if (bad) return { pushed: false, error: bad };
  const dir = SYNC_DIR();
  await git(["read-tree", "--empty"]); // a fresh index: only these files go in
  const paths: string[] = [];
  for (const [path, local] of files) {
    if (!existsSync(local)) continue; const dest = join(dir, path); mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, readFileSync(local)); paths.push(path);
  }
  for (const [path, text] of Object.entries(extra)) { const dest = join(dir, path); mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, text); paths.push(path); }
  for (let i = 0; i < paths.length; i += 50) await git(["add", "-f", "--", ...paths.slice(i, i + 50)]); // a few calls, not one per file
  const tree = await git(["write-tree"]); if (!tree.ok) return { pushed: false, error: `write-tree failed: ${tree.err}` };
  const commit = await git(["commit-tree", tree.out, "-m", `Bots (PC) ${new Date().toISOString().slice(0, 16)}Z`]); if (!commit.ok) return { pushed: false, error: `commit failed: ${commit.err}` };
  const p = await git(["push", "-q", `--force-with-lease=refs/heads/${branch}:${lease}`, "origin", `${commit.out}:refs/heads/${branch}`]);
  if (!p.ok) return { pushed: false, error: /stale info|rejected|fetch first/i.test(p.err) ? "someone else stepped the bots first; theirs is kept" : `push failed: ${p.err.slice(0, 200)}` };
  return { pushed: true, sha: commit.out };
}
