import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import ts from "typescript";

const CHINESE = /[\u4e00-\u9fff]/;
/** Only the Chinese-only mini program calls these. */
const MINI_PROGRAM = [
  "app/api/miniapp/", "lib/miniapp/", "lib/activities/runtime.server.ts", "lib/activities/public.server.ts",
  // The records visitors send and the public reads of each kind of activity.
  "lib/activities/kinds/danmaku.server.ts", "lib/activities/kinds/shop-checkin.server.ts", "lib/activities/forest.server.ts",
  "lib/activities/forest-state.server.ts", "lib/placements/runtime.server.ts", "lib/vps/localize.server.ts", "lib/anchor/recognition.server.ts",
];
/** Log-only calls never reach a reader's screen. */
const LOGGING = /^(console\.\w+|logError\w*|recordError\w*)$/;

/** Chinese messages the server can send to the Web app; `${…}` becomes {0}, {1}, … */
export function serverMessages(root) {
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "app/api", "app/super-admin", "app/admin", "lib"], { cwd: root, encoding: "utf8" })
    .split("\n").filter((file) => file.endsWith(".ts") && !file.endsWith(".d.ts") && file !== "lib/errors/server-messages.en.ts" && !MINI_PROGRAM.some((prefix) => file.startsWith(prefix)));
  const found = new Map();
  for (const file of new Set(files)) {
    let text;
    try { text = readFileSync(`${root}/${file}`, "utf8"); } catch { continue; }
    if (!CHINESE.test(text)) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const add = (message) => { if (CHINESE.test(message)) found.set(message, [...(found.get(message) ?? []), file]); };
    const visit = (node) => {
      if (ts.isCallExpression(node) && LOGGING.test(node.expression.getText(source))) return;
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node.text);
      if (ts.isTemplateExpression(node)) add(node.head.text + node.templateSpans.map((span, index) => `{${index}}${span.literal.text}`).join(""));
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}
