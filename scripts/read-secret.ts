import { createInterface } from "node:readline";

// Đọc mật khẩu lúc chạy script (không hiện trên màn hình, không ghi log, không nằm trong code / biến môi trường).
// Dùng chung: scripts/create-v63-test-accounts.ts (OGS-166), scripts/create-first-ceo.ts (OGS-168).

/** Đọc 1 dòng không hiện ký tự (terminal); stdin không phải terminal (dẫn ống) → đọc dòng kế tiếp. */
function readSecret(prompt: string, lines: AsyncIterator<string> | null): Promise<string> {
  if (lines) return lines.next().then((r) => (r.done ? "" : r.value));
  return new Promise((resolve) => {
    process.stdout.write(prompt);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

/** Đọc 1 dòng thường (hiện ký tự) — tên đăng nhập, tên hiển thị. Dẫn ống → đọc dòng kế tiếp. */
export function createLineReader(): { ask: (prompt: string) => Promise<string>; secret: (prompt: string) => Promise<string>; close: () => void } {
  const piped = !process.stdin.isTTY;
  const rl = piped ? createInterface({ input: process.stdin }) : null;
  const lines = rl ? rl[Symbol.asyncIterator]() : null;
  return {
    ask: (prompt) => {
      if (lines) return lines.next().then((r) => (r.done ? "" : r.value));
      const q = createInterface({ input: process.stdin, output: process.stdout });
      return new Promise((resolve) => q.question(prompt, (answer) => (q.close(), resolve(answer))));
    },
    secret: (prompt) => readSecret(prompt, lines),
    close: () => rl?.close(),
  };
}

/** Hỏi mật khẩu 2 lần; `problem` trả câu lỗi (không chứa mật khẩu) → in lỗi và thoát. */
export async function askPasswordTwice(
  prompt: string,
  problem: (password: string, confirm: string) => string | null,
  reader = createLineReader(),
): Promise<string> {
  const password = await reader.secret(prompt);
  const confirm = await reader.secret("Nhập lại mật khẩu: ");
  const bad = problem(password, confirm);
  if (bad) {
    console.error(`❌ ${bad}.`);
    process.exit(1);
  }
  return password;
}
