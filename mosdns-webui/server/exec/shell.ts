import { spawn } from "child_process";

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
}

export interface ExecOptions {
  timeoutMs?: number;
  cwd?: string;
  env?: Record<string, string>;
}

/**
 * 安全执行系统命令
 * - 使用 spawn (非 exec) 避免 shell 注入
 * - 参数数组化，不允许字符串拼接
 * - 默认超时 30 秒
 */
export async function execCommand(
  cmd: string,
  args: string[] = [],
  options: ExecOptions = {}
): Promise<ExecResult> {
  const timeout = options.timeoutMs ?? Number(process.env.COMMAND_TIMEOUT_MS || 30000);

  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      timeout,
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (data: Buffer) => {
      stdout += data.toString();
    });

    child.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    child.on("close", (code) => {
      resolve({
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        exitCode: code ?? -1,
        timedOut: false,
      });
    });

    child.on("error", (err) => {
      reject(new Error(`命令执行失败: ${cmd} ${args.join(" ")} — ${err.message}`));
    });
  });
}

/** 便捷方法：执行单行命令并返回 stdout */
export async function execLine(cmd: string, args: string[] = [], options?: ExecOptions): Promise<string> {
  const result = await execCommand(cmd, args, options);
  if (result.exitCode !== 0) {
    throw new Error(
      `命令失败 (exit ${result.exitCode}): ${result.stderr || result.stdout}`
    );
  }
  return result.stdout;
}
