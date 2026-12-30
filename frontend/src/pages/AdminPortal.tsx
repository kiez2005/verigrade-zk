import { useState } from "react";
import {
  Building2,
  Lock,
  CheckCircle2,
  XCircle,
  Award,
  RefreshCw,
  Plus,
  ShieldAlert,
} from "lucide-react";
import { api } from "../lib/api";

interface AdminPortalProps {
  overview: any;
  health: any;
  onRefresh: () => Promise<void>;
}

export function AdminPortal({ overview, health, onRefresh }: AdminPortalProps) {
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // New University form
  const [uniCode, setUniCode] = useState("");
  const [uniName, setUniName] = useState("");
  const [uniDomain, setUniDomain] = useState("");

  // New Course form
  const [instCode, setInstCode] = useState("UIT");
  const [semester, setSemester] = useState("2025-2026-HK2");
  const [courseCode, setCourseCode] = useState("");
  const [courseName, setCourseName] = useState("");

  // SBT Issue form
  const [sbtStudentId, setSbtStudentId] = useState("22520001");
  const [sbtCredType, setSbtCredType] = useState(0);
  const [sbtTitle, setSbtTitle] = useState("Chứng nhận Xuất sắc Học phần Blockchain");

  // Lost Wallet Reissue map
  const [reissueWallet, setReissueWallet] = useState<Record<number, string>>({});

  async function runAction(fn: () => Promise<any>, successText: string) {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fn();
      setStatusMsg({
        type: "ok",
        text: `${successText}${res.txHash ? ` (TX: ${res.txHash.slice(0, 14)}...)` : ""}`,
      });
      await onRefresh();
    } catch (e: any) {
      setStatusMsg({ type: "err", text: e.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Portal Quản trị: Bộ GD&amp;ĐT • Phòng Đào tạo • Trưởng khoa
          </h1>
          <p className="text-sm text-slate-400">
            Quản lý mạng lưới đa trường (InstitutionRegistry), chốt sổ điểm, phê duyệt phúc khảo đa cấp &amp; vòng đời Soulbound Token (ERC-5192).
          </p>
        </div>
        <button
          onClick={() => onRefresh()}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Làm mới On-chain
        </button>
      </div>

      {statusMsg && (
        <div
          className={`rounded-xl border p-3.5 text-sm ${
            statusMsg.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/40 bg-rose-500/10 text-rose-300"
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* 1. Multi-Approval Grade Appeal Queue */}
      <div className="rounded-xl border border-sky-500/30 bg-slate-900/80 p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-white">
              <ShieldAlert className="h-5 w-5 text-sky-400" />
              Hàng đợi Phúc khảo Đa cấp (Multi-Approval Anti-Collusion)
            </h2>
            <p className="text-xs text-slate-400">
              Quy trình bắt buộc: Giảng viên đề xuất → <strong>Bước 2: Trưởng khoa duyệt</strong> →{" "}
              <strong>Bước 3: Phòng Đào tạo phê duyệt cuối</strong> (Smart Contract chặn tự duyệt &amp; chặn nhảy cóc).
            </p>
          </div>
          <span className="rounded-full bg-sky-500/15 px-3 py-1 font-mono text-xs text-sky-300">
            {(overview?.appeals || []).length} hồ sơ
          </span>
        </div>

        {(overview?.appeals || []).length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">
            Chưa có yêu cầu phúc khảo nào. Hãy sang <strong>Portal Giảng viên</strong> → tab{" "}
            <em>Đề xuất Phúc khảo</em> trên môn đã khóa (VD: NT547) để thử luồng duyệt 2 cấp!
          </div>
        ) : (
          <div className="space-y-3">
            {overview.appeals.map((a: any) => (
              <div
                key={a.appealId}
                className="flex flex-col justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/70 p-4 md:flex-row md:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-sky-400">
                      Appeal #{a.appealId}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-200">
                      MSSV: {a.studentId}
                    </span>
                    <span className="font-mono text-xs font-bold text-amber-300">
                      {(a.oldScore / 100).toFixed(2)} → {(a.newScore / 100).toFixed(2)}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        a.status === "Executed"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : a.status === "DeanApproved"
                          ? "bg-amber-500/20 text-amber-300"
                          : a.status === "Rejected"
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-sky-500/20 text-sky-300"
                      }`}
                    >
                      {a.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">Lý do: {a.reason}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    Minh chứng IPFS: {a.reasonCid}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {a.status === "Pending" && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            () => api.deanApproveAppeal(a.appealId),
                            `Trưởng khoa đã duyệt Appeal #${a.appealId}`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Bước 2: Trưởng khoa duyệt
                      </button>
                      <button
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            () => api.rejectAppeal(a.appealId, "Không đủ minh chứng phúc khảo"),
                            `Đã từ chối Appeal #${a.appealId}`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Từ chối
                      </button>
                    </>
                  )}
                  {a.status === "DeanApproved" && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () => api.adminApproveAppeal(a.appealId),
                          `Phòng Đào tạo đã thực thi cập nhật Merkle Root cho Appeal #${a.appealId}`
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Bước 3: Phòng ĐT Phê duyệt &amp; Cập nhật On-chain
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Course Management & Locking */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-2">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-white">
            <Lock className="h-5 w-5 text-emerald-400" />
            Danh sách Lớp học phần On-Chain &amp; Chốt sổ điểm
          </h2>
          <div className="space-y-3">
            {(overview?.courses || []).map((c: any) => (
              <div
                key={c.courseKey}
                className="flex flex-col justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-emerald-400">
                      {c.courseCode}
                    </span>
                    <span className="text-sm font-semibold text-white">{c.courseName}</span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                      v{c.version}
                    </span>
                    {c.locked ? (
                      <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                        Đã khóa sổ
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                        Đang mở nhập điểm
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    HK: {c.semester} • {c.studentCount} SV • Root:{" "}
                    {c.merkleRoot === "0x" + "0".repeat(64)
                      ? "Chưa neo"
                      : `${c.merkleRoot.slice(0, 14)}...${c.merkleRoot.slice(-8)}`}
                  </div>
                </div>
                {!c.locked && c.merkleRoot !== "0x" + "0".repeat(64) && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        () => api.lockCourse(c.courseKey),
                        `Đã khóa sổ môn ${c.courseCode} on-chain`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                  >
                    <Lock className="h-3.5 w-3.5" /> Chốt sổ điểm
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Create Course Form */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="mb-3 flex items-center gap-2 font-bold text-white">
            <Plus className="h-4 w-4 text-emerald-400" /> Mở Học phần mới
          </h3>
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block text-slate-400">Trường Đại học</label>
              <select
                value={instCode}
                onChange={(e) => setInstCode(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              >
                {(overview?.institutions || []).map((i: any) => (
                  <option key={i.id} value={i.code}>
                    {i.code} — {i.domain}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-slate-400">Học kỳ</label>
              <input
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">Mã môn học (VD: SE347)</label>
              <input
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder="SE347"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">Tên học phần</label>
              <input
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
                placeholder="Công nghệ Web & Smart Contract"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>
            <button
              disabled={busy || !courseCode || !courseName}
              onClick={() =>
                runAction(
                  async () => {
                    const r = await api.createCourse({
                      institutionCode: instCode,
                      semester,
                      courseCode,
                      courseName,
                    });
                    setCourseCode("");
                    setCourseName("");
                    return r;
                  },
                  `Đã tạo học phần ${courseCode} trên GradeRegistry`
                )
              }
              className="w-full rounded-lg bg-emerald-500 py-2 font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              Tạo học phần &amp; Phân công GV 0-ETH
            </button>
          </div>
        </div>
      </div>

      {/* 3. Soulbound Token (ERC-5192) Lifecycle + Lost Wallet Recovery */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-2">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-white">
            <Award className="h-5 w-5 text-rose-400" />
            Quản lý Chứng chỉ Soulbound (ERC-5192) — Thu hồi &amp; Cấp lại khi mất ví
          </h2>
          <div className="space-y-3">
            {(overview?.sbts || []).map((sbt: any) => (
              <div
                key={sbt.tokenId}
                className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-rose-300">
                      SBT #{sbt.tokenId}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-200">
                      {sbt.credType}
                    </span>
                    <span className="rounded bg-violet-500/20 px-2 py-0.5 font-mono text-[11px] text-violet-300">
                      ERC-5192 Locked
                    </span>
                    {sbt.revoked ? (
                      <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                        Đã thu hồi {sbt.replacedByTokenId > 0 ? `(→ SBT #${sbt.replacedByTokenId})` : ""}
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                        Hợp lệ
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    Owner: {sbt.owner.slice(0, 8)}...{sbt.owner.slice(-6)}
                  </span>
                </div>
                {!sbt.revoked && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      value={reissueWallet[sbt.tokenId] || ""}
                      onChange={(e) =>
                        setReissueWallet({ ...reissueWallet, [sbt.tokenId]: e.target.value })
                      }
                      placeholder={
                        health?.demoAccounts?.student2 || "Nhập ví mới của SV để cấp lại (0x...)"
                      }
                      className="min-w-56 flex-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-white"
                    />
                    <button
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            api.reissueSbt(
                              sbt.tokenId,
                              reissueWallet[sbt.tokenId] || health?.demoAccounts?.student2
                            ),
                          `Đã thu hồi SBT #${sbt.tokenId} và cấp lại sang ví mới!`
                        )
                      }
                      className="rounded-lg bg-cyan-500/20 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/30"
                    >
                      Cấp lại (Mất ví)
                    </button>
                    <button
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () => api.revokeSbt(sbt.tokenId, "Thu hồi hành chính (Bitmap)"),
                          `Đã thu hồi SBT #${sbt.tokenId} qua On-chain Bitmap`
                        )
                      }
                      className="rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/30"
                    >
                      Thu hồi
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Issue SBT Form */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="mb-3 flex items-center gap-2 font-bold text-white">
            <Award className="h-4 w-4 text-rose-400" /> Phát hành SBT / OpenBadge 3.0
          </h3>
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block text-slate-400">Sinh viên</label>
              <select
                value={sbtStudentId}
                onChange={(e) => setSbtStudentId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              >
                {(overview?.students || []).map((s: any) => (
                  <option key={s.student_id} value={s.student_id}>
                    {s.student_id} — {s.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-slate-400">Loại chứng chỉ</label>
              <select
                value={sbtCredType}
                onChange={(e) => setSbtCredType(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              >
                <option value={0}>Bảng điểm Học kỳ (SemesterTranscript)</option>
                <option value={1}>Bằng Tốt nghiệp (GraduationDiploma)</option>
                <option value={2}>Micro-Credential (OpenBadges 3.0)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-slate-400">Tiêu đề chứng chỉ</label>
              <input
                value={sbtTitle}
                onChange={(e) => setSbtTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>
            <button
              disabled={busy}
              onClick={() =>
                runAction(
                  () =>
                    api.issueSbt({
                      studentId: sbtStudentId,
                      credType: sbtCredType,
                      title: sbtTitle,
                    }),
                  `Đã phát hành Soulbound Token (ERC-5192) cho SV ${sbtStudentId}`
                )
              }
              className="w-full rounded-lg bg-rose-500 py-2 font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
            >
              Mint Soulbound NFT &amp; Pin IPFS
            </button>
          </div>
        </div>
      </div>

      {/* 4. Ministry Multi-Institution Registry */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-white">
          <Building2 className="h-5 w-5 text-cyan-400" />
          Bộ GD&amp;ĐT — Mạng lưới Đa trường Đại học (InstitutionRegistry + DNS-TXT)
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          {(overview?.institutions || []).map((inst: any) => (
            <div
              key={inst.id}
              className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-bold text-cyan-400">{inst.code}</span>
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] text-emerald-300">
                  {inst.active ? "Active" : "Suspended"}
                </span>
              </div>
              <div className="mt-1 font-medium text-white">{inst.name}</div>
              <div className="mt-2 font-mono text-[11px] text-slate-400">
                Domain: {inst.domain}
                <br />
                DID: {inst.did}
              </div>
            </div>
          ))}

          {/* Register New University */}
          <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/40 p-3.5 text-xs">
            <div className="mb-2 font-semibold text-slate-200">+ Cấp phép trường mới</div>
            <div className="space-y-2">
              <input
                value={uniCode}
                onChange={(e) => setUniCode(e.target.value.toUpperCase())}
                placeholder="Mã trường (VD: FPTU)"
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
              />
              <input
                value={uniName}
                onChange={(e) => setUniName(e.target.value)}
                placeholder="Tên trường"
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
              />
              <input
                value={uniDomain}
                onChange={(e) => setUniDomain(e.target.value)}
                placeholder="Domain DNS-TXT (VD: fpt.edu.vn)"
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
              />
              <button
                disabled={busy || !uniCode || !uniName || !uniDomain}
                onClick={() =>
                  runAction(
                    async () => {
                      const r = await api.registerInstitution({
                        code: uniCode,
                        name: uniName,
                        domain: uniDomain,
                      });
                      setUniCode("");
                      setUniName("");
                      setUniDomain("");
                      return r;
                    },
                    `Bộ GD&ĐT đã đăng ký trường ${uniCode}`
                  )
                }
                className="w-full rounded bg-cyan-500 py-1.5 font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                Đăng ký On-Chain
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
