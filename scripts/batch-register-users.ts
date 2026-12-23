/**
 * 批量注册User脚本
 *
 * 直接写入自建数据库：auth.users / auth.account（Better Auth 读取的表），触发器
 * handle_new_user() 同步 public.users 并创建个人团队（v2 组织，无合集）；可选再把
 * 用户加入指定组织（--workspace 已停用：合集没有成员关系）。
 *
 * 用法:
 *   1. 在 .env.local 中配置:
 *        DATABASE_URL=postgres://user:pass@host:5432/dbname
 *
 *   2. 把要注册的用户写进 users.json（已被 .gitignore 忽略）。仓库是公开的，
 *      邮箱和密码不能写进源码，每人使用不同的初始密码
 *
 *   3. 运行（必须带 --conditions react-server）:
 *        npx tsx --conditions react-server scripts/batch-register-users.ts --file users.json
 *
 *      lib/db 与 lib/auth/users.server 以 `import "server-only"` 标记，该包在
 *      非 React Server 环境下一经 import 就抛错；"react-server" 这个 exports
 *      condition 让它解析到空模块（见 node_modules/server-only/package.json）。
 *
 *   可选参数:
 *     --dry-run                  仅打印即将创建的User，不实际执行
 *     --file <path>              必填。从 JSON 文件读取User列表 (格式见下方 UserInput)
 *     --org <uuid>               将所有用户加入指定组织
 *     --org-role <role>          组织角色 (owner/admin/member/viewer，默认 member)
 *     --workspace <uuid>         已停用（仅为兼容旧命令保留，会被忽略）：团队成员按组织角色访问全部合集
 *     --workspace-role <role>    已停用（同上）
 *
 *   示例:
 *     npx tsx --conditions react-server scripts/batch-register-users.ts --dry-run
 *     npx tsx --conditions react-server scripts/batch-register-users.ts --file users.json
 *     npx tsx --conditions react-server scripts/batch-register-users.ts --file users.json --org <org_uuid> --workspace <ws_uuid>
 *     npx tsx --conditions react-server scripts/batch-register-users.ts --file users.json --org <org_uuid> --org-role admin
 */

import * as fs from "fs";
import * as path from "path";
import { loadEnvFile } from "./lib/env";

// ─── 类型定义 ────────────────────────────────────────────

type OrgRole = "owner" | "admin" | "member" | "viewer";
type ProjectRole = "manager" | "editor" | "viewer";
const PROJECT_ROLES: ProjectRole[] = ["manager", "editor", "viewer"];


interface UserInput {
  email: string;
  password: string;
  /** User显示名称（可选） */
  name?: string;
  /** 已弃用：自建认证没有 user_metadata，保留字段仅为兼容旧的 JSON 文件，会被忽略 */
  metadata?: Record<string, unknown>;
  /** 覆盖全局 --org（可选） */
  orgId?: string;
  /** 覆盖全局 --org-role（可选） */
  orgRole?: OrgRole;
  /** 覆盖全局 --workspace（可选） */
  workspaceId?: string;
  /** 覆盖全局 --workspace-role（可选）：manager / editor / viewer */
  workspaceRole?: ProjectRole;
}

interface Result {
  email: string;
  success: boolean;
  userId?: string;
  orgAssigned?: boolean;
  workspaceAssigned?: boolean;
  error?: string;
}

// ─── 主函数 ──────────────────────────────────────────────

async function main() {
  // lib/db 在模块加载时就读取 DATABASE_URL，所以先加载 .env.local，再动态 import
  loadEnvFile();

  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");

  // 解析 org / workspace 全局参数
  const globalOrgId = getArg(args, "--org");
  const globalOrgRole = (getArg(args, "--org-role") ?? "member") as OrgRole;
  const globalWorkspaceId = getArg(args, "--workspace");
  const globalWorkspaceRole = (getArg(args, "--workspace-role") ?? "editor") as ProjectRole;

  const validOrgRoles: OrgRole[] = ["owner", "admin", "member", "viewer"];
  if (!validOrgRoles.includes(globalOrgRole)) {
    console.error(
      `❌ 无效的 --org-role: "${globalOrgRole}"，允许值: ${validOrgRoles.join(", ")}`,
    );
    process.exit(1);
  }
  if (!PROJECT_ROLES.includes(globalWorkspaceRole)) {
    console.error(
      `❌ 无效的 --workspace-role: "${globalWorkspaceRole}"，允许值: ${PROJECT_ROLES.join(", ")}`,
    );
    process.exit(1);
  }

  // 用户列表只从文件读取，不写进源码
  const file = getArg(args, "--file");
  if (!file) {
    console.error("❌ 请用 --file 指定用户列表的 JSON 文件");
    process.exit(1);
  }
  const filePath = path.resolve(process.cwd(), file);
  if (!fs.existsSync(filePath)) {
    console.error(`❌ 文件不存在: ${filePath}`);
    process.exit(1);
  }
  const users = JSON.parse(fs.readFileSync(filePath, "utf-8")) as UserInput[];
  if (!users.length) {
    console.error("❌ 用户列表为空");
    process.exit(1);
  }
  console.log(`📄 从文件加载了 ${users.length} 个User`);

  // 验证环境变量
  if (!process.env.DATABASE_URL) {
    console.error("❌ 缺少环境变量，请在 .env.local 中配置:");
    console.error("   - DATABASE_URL");
    process.exit(1);
  }

  const { db } = await import("@/lib/db");
  const { createUserWithPassword } = await import("@/lib/auth/users.server");

  // 打印配置摘要
  console.log(`\n🚀 准备注册 ${users.length} 个User`);
  if (globalOrgId) {
    console.log(`   组织 ID  : ${globalOrgId} (角色: ${globalOrgRole})`);
  }
  if (globalWorkspaceId) {
    console.log(
      `   工作区 ID: ${globalWorkspaceId}（已停用，将被忽略：访问权限只来自组织角色）`,
    );
  }
  if (dryRun) {
    console.log("⚠️  DRY RUN 模式 — 不会实际创建User\n");
  }
  console.log("─".repeat(60));

  // 逐个注册
  const results: Result[] = [];
  let successCount = 0;
  let failCount = 0;

  for (let i = 0; i < users.length; i++) {
    const user = users[i];
    const index = `[${i + 1}/${users.length}]`;

    // 合并每用户覆盖与全局参数
    const orgId = user.orgId ?? globalOrgId;
    const orgRole = (user.orgRole ?? globalOrgRole) as OrgRole;
    const workspaceId = user.workspaceId ?? globalWorkspaceId;
    const requestedWorkspaceRole = user.workspaceRole ?? globalWorkspaceRole;
    if (!PROJECT_ROLES.includes(requestedWorkspaceRole)) {
      console.log(`${index} ⏭️  跳过 ${user.email}: 无效的 workspaceRole "${requestedWorkspaceRole}"`);
      results.push({ email: user.email || "(empty)", success: false, error: "无效的 workspaceRole" });
      failCount++;
      continue;
    }

    // 基本验证
    if (!user.email || !user.password) {
      console.log(`${index} ⏭️  跳过: 缺少 email 或 password`);
      results.push({
        email: user.email || "(empty)",
        success: false,
        error: "缺少 email 或 password",
      });
      failCount++;
      continue;
    }

    if (user.password.length < 6) {
      console.log(`${index} ⏭️  跳过 ${user.email}: 密码长度不足 6 位`);
      results.push({
        email: user.email,
        success: false,
        error: "密码长度不足 6 位",
      });
      failCount++;
      continue;
    }

    if (dryRun) {
      const tags = [
        `name: ${user.name || "-"}`,
        orgId ? `org: ${orgId} (${orgRole})` : null,
        workspaceId ? `ws: ${workspaceId} (已忽略)` : null,
      ]
        .filter(Boolean)
        .join(", ");
      console.log(`${index} 🔍 ${user.email} (${tags})`);
      results.push({ email: user.email, success: true });
      successCount++;
      continue;
    }

    try {
      // ① 创建 auth 用户（邮箱自动确认）；触发器同步 public.users（含 name）
      //    邮箱已注册时抛 UserExistsError，走下方统一的失败处理
      const { id: userId } = await createUserWithPassword({
        email: user.email,
        password: user.password,
        name: user.name,
        emailVerified: true,
      });

      // ② 加入组织（已是成员则更新角色）
      let orgAssigned = false;
      if (orgId) {
        try {
          await db
            .insertInto("organization_member")
            .values({ organization_id: orgId, user_id: userId, role: orgRole })
            .onConflict((oc) =>
              oc.columns(["organization_id", "user_id"]).doUpdateSet({ role: orgRole }),
            )
            .execute();
          orgAssigned = true;
        } catch (orgError) {
          console.warn(
            `${index} ⚠️  ${user.email} — 加入组织失败: ${errorMessage(orgError)}`,
          );
        }
      }

      // ③ 工作区分配已停用：团队成员按组织角色访问全部合集，不再写入 workspace_assignment。
      const workspaceAssigned = false;
      if (workspaceId) {
        console.warn(`${index} ℹ️  ${user.email} — 忽略 --workspace：合集没有成员关系，访问权限只来自组织角色`);
      }

      const tags = [
        orgAssigned ? `org ✅` : null,
        workspaceAssigned ? `ws ✅` : null,
      ]
        .filter(Boolean)
        .join(" ");
      console.log(
        `${index} ✅ ${user.email} (id: ${userId})${tags ? " — " + tags : ""}`,
      );
      results.push({
        email: user.email,
        success: true,
        userId,
        orgAssigned,
        workspaceAssigned,
      });
      successCount++;
    } catch (err) {
      const message = errorMessage(err);
      console.log(`${index} ❌ ${user.email} — ${message}`);
      results.push({ email: user.email, success: false, error: message });
      failCount++;
    }
  }

  // 汇总
  console.log("─".repeat(60));
  console.log(
    `\n📊 完成: ${successCount} 成功, ${failCount} 失败, 共 ${users.length} 个`,
  );

  // 如果有失败，输出失败详情
  const failed = results.filter((r) => !r.success);
  if (failed.length > 0) {
    console.log("\n❌ 失败详情:");
    for (const f of failed) {
      console.log(`   ${f.email}: ${f.error}`);
    }
  }

  // 输出结果到 JSON 文件
  const outputPath = path.resolve(process.cwd(), "batch-register-results.json");
  fs.writeFileSync(outputPath, JSON.stringify(results, null, 2), "utf-8");
  console.log(`\n📁 结果已保存到 ${outputPath}`);

  // 关闭连接池，否则进程不会退出
  await db.destroy();
}

/** 从 argv 中读取命名参数值，例如 getArg(args, '--org') */
function getArg(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")) {
    return args[idx + 1];
  }
  return undefined;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

main().catch((err) => {
  console.error("脚本执行出错:", err);
  process.exit(1);
});
