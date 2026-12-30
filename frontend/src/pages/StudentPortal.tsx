import { useEffect, useState } from "react";
import {
  EyeOff,
  Download,
  Share2,
  FileText,
  Award,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Clock,
  ArrowRight,
  Copy,
} from "lucide-react";
import { api } from "../lib/api";
import { generateBrowserGpaZkProof, GeneratedZkProofBundle } from "../lib/zkProver";
import { exportTamperEvidentTranscriptPdf } from "../lib/pdfExport";
import { deployment } from "../lib/contracts";

interface StudentPortalProps {
  overview: any;
  onSendZkToVerifier: (bundle: GeneratedZkProofBundle) => void;
  onSendVcToVerifier: (vc: any) => void;
}

export function StudentPortal({
  overview,
  onSendZkToVerifier,
  onSendVcToVerifier,
}: StudentPortalProps) {
  const [studentId, setStudentId] = useState("22520001");
  const [data, setData] = useState<any>(null);
  const [hiddenCodes, setHiddenCodes] = useState<string[]>(["PE012"]);

  // ZK-SNARK Prover state
  const [threshold, setThreshold] = useState("3.20");
  const [zkBusy, setZkBusy] = useState(false);
  const [zkProof, setZkProof] = useState<GeneratedZkProofBundle | null>(null);
  const [zkError, setZkError] = useState<string | null>(null);

  // Share link & PDF feedback
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);

  async function loadStudent(sid: string) {
    const res = await api.getStudent(sid);
    setData(res);
    setZkProof(null);
    setZkError(null);
    setShareUrl(null);
  }

  useEffect(() => {
    loadStudent(studentId).catch(() => {});
  }, [studentId]);

  function toggleHideCourse(code: string) {
    setHiddenCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  }

  async function handleDownloadVC(openInVerifier = false) {
    const res = await api.generateVC(studentId, hiddenCodes);
    if (openInVerifier) {
      onSendVcToVerifier(res.vc);
      return;
    }
    const blob = new Blob([JSON.stringify(res.vc, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `VeriGrade_${studentId}.edugrade.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleExportPdf() {
    if (!data) return;
    const disclosed = (data.grades || []).filter((g: any) => !hiddenCodes.includes(g.course_code));
    const linkRes = await api.createShareLink(studentId, hiddenCodes, 168);
    const verifyUrl = `${window.location.origin}/?share=${linkRes.token}`;
    const res = await exportTamperEvidentTranscriptPdf({
      institutionName: "UIT - VNUHCM",
      institutionDomain: "uit.edu.vn",
      studentId: data.student.student_id,
      fullName: data.student.full_name,
      gpa: (data.student.gpa_scaled / 100).toFixed(2),
      courses: disclosed.map((g: any) => ({
        courseCode: g.course_code,
        courseName: g.course_name,
        semester: g.semester,
        scoreScaled: g.score_scaled,
      })),
      verifyUrl,
      gradeRegistryAddress: deployment.addresses.GradeRegistry,
      zkCommitment: data.student.zk_commitment,
    });
    setPdfNotice(`Đã tải ${res.filename} • SHA-256: ${res.pdfSha256.slice(0, 22)}...`);
    setShareUrl(verifyUrl);
    await loadStudent(studentId);
  }

  async function handleCreateShareLink() {
    const res = await api.createShareLink(studentId, hiddenCodes, 168);
    const url = `${window.location.origin}/?share=${res.token}`;
    setShareUrl(url);
    await loadStudent(studentId);
  }

  async function handleGenerateZkProof() {
    if (!data) return;
    setZkBusy(true);
    setZkError(null);
    setZkProof(null);
    try {
      const thresholdScaled = Math.round(Number(threshold) * 100);
      const instId = (deployment.institutions as any)[data.student.institution_code] || deployment.institutions.UIT;
      const bundle = await generateBrowserGpaZkProof({
        institutionId: instId,
        studentId: data.student.student_id,
        studentIdHash: data.student.student_id_hash,
        actualGpaScaled: data.student.gpa_scaled,
        salt: data.student.zk_salt,
        thresholdScaled,
        commitment: data.student.zk_commitment,
      });
      setZkProof(bundle);
    } catch (err: any) {
      setZkError(
        `Mạch ZK từ chối tạo bằng chứng! (Lý do: GPA thực tế ${(
          data.student.gpa_scaled / 100
        ).toFixed(2)} nhỏ hơn ngưỡng yêu cầu ${threshold} — không thể gian lận chứng minh!)`
      );
    } finally {
      setZkBusy(false);
    }
  }

  function buildLinkedInUrl(sbt: any) {
    const verifyUrl = `${window.location.origin}/?sbt=${sbt.tokenId}`;
    const params = new URLSearchParams({
      startTask: "CERTIFICATION_NAME",
      name: `VeriGrade ${sbt.credType} (#${sbt.tokenId})`,
      organizationName: "University of Information Technology - VNUHCM",
      issueYear: String(new Date(sbt.issuedAt * 1000).getFullYear()),
      issueMonth: String(new Date(sbt.issuedAt * 1000).getMonth() + 1),
      certId: `VGRADE-SBT-${sbt.tokenId}`,
      certUrl: verifyUrl,
    });
    return `https://www.linkedin.com/profile/add?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      {/* Header + Student Selector */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-white">Portal Sinh viên — Ví Học tập &amp; Quyền riêng tư ZK</h1>
          <p className="text-sm text-slate-400">
            Ẩn môn học chọn lọc (OpenCerts), sinh bằng chứng Zero-Knowledge GPA trên trình duyệt, xuất W3C VC 2.0 / PDF QR và gắn LinkedIn.
          </p>
        </div>
        <select
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-medium text-white"
        >
          {(overview?.students || []).map((s: any) => (
            <option key={s.student_id} value={s.student_id}>
              {s.student_id} — {s.full_name} (GPA {(s.gpa_scaled / 100).toFixed(2)})
            </option>
          ))}
        </select>
      </div>

      {data && (
        <>
          {/* 1. In-Browser Groth16 ZK-SNARK Prover (Star Feature!) */}
          <div className="rounded-2xl border border-violet-500/40 bg-gradient-to-br from-violet-950/50 via-slate-900 to-slate-900 p-6">
            <div className="flex flex-col justify-between gap-6 lg:flex-row">
              <div className="max-w-xl space-y-3">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/20 px-3 py-1 text-xs font-semibold text-violet-300">
                  <Sparkles className="h-3.5 w-3.5" /> Groth16 Zero-Knowledge Prover (Chạy WASM 100% trên trình duyệt)
                </div>
                <h2 className="text-xl font-bold text-white">
                  Chứng minh đạt ngưỡng GPA mà KHÔNG lộ điểm thật
                </h2>
                <p className="text-xs leading-relaxed text-slate-300">
                  GPA thật của bạn (<strong>{(data.student.gpa_scaled / 100).toFixed(2)} / 4.00</strong>) và chuỗi{" "}
                  <code className="text-violet-300">salt</code> chỉ tồn tại trên máy bạn. Mạch{" "}
                  <code className="text-violet-300">gpa_threshold.circom</code> tạo bằng chứng toán học chứng minh{" "}
                  <code>Poseidon(gpa, salt) == OnChainCommitment</code> và <code>gpa &gt;= threshold</code>.
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs text-slate-400">Ngưỡng nhà tuyển dụng yêu cầu:</span>
                  {["3.00", "3.20", "3.60", "3.80"].map((val) => (
                    <button
                      key={val}
                      onClick={() => setThreshold(val)}
                      className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold ${
                        threshold === val
                          ? "bg-violet-500 text-white"
                          : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                      }`}
                    >
                      ≥ {val}
                    </button>
                  ))}
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max="4"
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                    className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white"
                  />
                </div>

                <button
                  disabled={zkBusy}
                  onClick={handleGenerateZkProof}
                  className="inline-flex items-center gap-2 rounded-lg bg-violet-500 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-violet-400 disabled:opacity-50"
                >
                  <EyeOff className="h-4 w-4" />
                  {zkBusy
                    ? "Đang tính Groth16 ZK Proof (WASM)..."
                    : `Tạo ZK-SNARK Proof: Chứng minh GPA ≥ ${threshold}`}
                </button>
              </div>

              <div className="w-full rounded-xl border border-slate-800 bg-slate-950/80 p-4 lg:w-[440px]">
                <div className="mb-2 text-xs font-semibold text-slate-400">
                  Bằng chứng Groth16 Proof Output
                </div>
                {zkError && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
                    {zkError}
                  </div>
                )}
                {zkProof ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between rounded-lg bg-emerald-500/15 px-3 py-2 text-xs text-emerald-300">
                      <span className="font-semibold">
                        Sinh ZK Proof thành công trong {zkProof.proofTimeMs}ms!
                      </span>
                      <span className="font-mono">GPA ≥ {(zkProof.thresholdScaled / 100).toFixed(2)}</span>
                    </div>
                    <pre className="max-h-36 overflow-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[10px] text-violet-200">
                      {JSON.stringify(
                        {
                          protocol: zkProof.protocol,
                          publicSignals: zkProof.publicSignals,
                          pA: zkProof.solidityCalldata.pA,
                          note: "Actual GPA & salt NOT included!",
                        },
                        null,
                        2
                      )}
                    </pre>
                    <div className="flex gap-2">
                      <button
                        onClick={() => onSendZkToVerifier(zkProof)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                      >
                        Gửi sang Trang Verify On-Chain <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => navigator.clipboard.writeText(JSON.stringify(zkProof, null, 2))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200 hover:bg-slate-700"
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </button>
                    </div>
                  </div>
                ) : (
                  !zkError && (
                    <div className="py-8 text-center text-xs text-slate-500">
                      Bấm nút bên trái để chạy mạch Circom thật trên trình duyệt.
                      <br />
                      Thử chọn <strong>≥ 3.80</strong> cho SV GPA 3.68 để thấy mạch ZK chặn gian lận!
                    </div>
                  )
                )}
              </div>
            </div>
          </div>

          {/* 2. Selective Disclosure Grades Table (OpenCerts style) */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-center">
              <div>
                <h2 className="text-lg font-bold text-white">
                  Bảng điểm Học phần &amp; Tiết lộ Chọn lọc (Selective Disclosure)
                </h2>
                <p className="text-xs text-slate-400">
                  Bỏ tick những môn bạn muốn <strong>ẩn</strong> trước khi xuất file <code>.edugrade.json</code> (W3C VC 2.0) — các môn còn lại vẫn giữ nguyên Merkle Proof xác thực on-chain!
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => handleDownloadVC(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Download className="h-3.5 w-3.5" /> Tải .edugrade.json
                </button>
                <button
                  onClick={() => handleDownloadVC(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Kiểm thử trên Verifier
                </button>
                <button
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                >
                  <FileText className="h-3.5 w-3.5" /> Xuất PDF + QR
                </button>
                <button
                  onClick={handleCreateShareLink}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/25"
                >
                  <Share2 className="h-3.5 w-3.5" /> Tạo Link 7 ngày
                </button>
              </div>
            </div>

            {(shareUrl || pdfNotice) && (
              <div className="mb-4 space-y-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-3 text-xs text-cyan-200">
                {pdfNotice && <div>{pdfNotice}</div>}
                {shareUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Link chia sẻ tạm thời (TTL 7 ngày):{" "}
                      <a href={shareUrl} className="font-mono underline">
                        {shareUrl}
                      </a>
                    </span>
                    <button
                      onClick={() => navigator.clipboard.writeText(shareUrl)}
                      className="rounded bg-cyan-500/20 px-2 py-0.5 text-[11px] hover:bg-cyan-500/30"
                    >
                      Copy Link
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-3">Công khai</th>
                    <th className="py-2 pr-4">Mã môn</th>
                    <th className="py-2 pr-4">Tên học phần</th>
                    <th className="py-2 pr-4">Học kỳ</th>
                    <th className="py-2 pr-4">Điểm (10)</th>
                    <th className="py-2 pr-4">Merkle Proof</th>
                    <th className="py-2">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {(data.grades || []).map((g: any) => {
                    const isHidden = hiddenCodes.includes(g.course_code);
                    return (
                      <tr key={g.course_key} className={isHidden ? "opacity-50" : ""}>
                        <td className="py-3 pr-3">
                          <input
                            type="checkbox"
                            checked={!isHidden}
                            onChange={() => toggleHideCourse(g.course_code)}
                            className="h-4 w-4 accent-emerald-500"
                          />
                        </td>
                        <td className="py-3 pr-4 font-mono font-bold text-emerald-400">
                          {g.course_code}
                        </td>
                        <td className="py-3 pr-4 font-medium text-white">
                          {g.course_name}
                          {isHidden && (
                            <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-amber-300">
                              Đã ẩn khi xuất VC
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-slate-400">{g.semester}</td>
                        <td className="py-3 pr-4 font-mono text-sm font-bold text-white">
                          {(g.score_scaled / 100).toFixed(2)}
                        </td>
                        <td className="py-3 pr-4 font-mono text-[11px] text-slate-400">
                          {g.merkleProof.length} hashes
                        </td>
                        <td className="py-3">
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                            v{g.version} {g.locked ? "• Locked" : "• Open"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3. Soulbound Credentials (ERC-5192) + Add to LinkedIn + Employer Analytics */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <h3 className="mb-3 flex items-center gap-2 font-bold text-white">
                <Award className="h-5 w-5 text-rose-400" />
                Chứng chỉ Soulbound (ERC-5192) &amp; LinkedIn
              </h3>
              <div className="space-y-3">
                {(data.sbts || []).length === 0 ? (
                  <p className="text-xs text-slate-400">Sinh viên này chưa được cấp SBT.</p>
                ) : (
                  data.sbts.map((sbt: any) => (
                    <div
                      key={sbt.tokenId}
                      className="rounded-xl border border-slate-800 bg-gradient-to-r from-slate-950 to-rose-950/20 p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-bold text-rose-300">
                              SBT #{sbt.tokenId}
                            </span>
                            <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-white">
                              {sbt.credType}
                            </span>
                            {sbt.revoked ? (
                              <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] text-rose-300">
                                Đã thu hồi
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">
                                Soulbound Active
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 font-mono text-[11px] text-slate-400">
                            URI: {sbt.uri}
                            <br />
                            Doc Hash: {sbt.documentHash.slice(0, 22)}...
                          </div>
                        </div>
                        <a
                          href={buildLinkedInUrl(sbt)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0A66C2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#004182]"
                        >
                          Add to LinkedIn <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <h3 className="mb-3 flex items-center gap-2 font-bold text-white">
                <Clock className="h-5 w-5 text-cyan-400" />
                Thống kê Lượt Nhà tuyển dụng Xác thực
              </h3>
              {(data.verificationLogs || []).length === 0 ? (
                <p className="text-xs text-slate-400">
                  Chưa có lượt xác thực nào. Khi nhà tuyển dụng kiểm tra bảng điểm hoặc mở link chia sẻ, lịch sử sẽ hiện tại đây.
                </p>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.verificationLogs.map((log: any) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2"
                    >
                      <div>
                        <span className="font-semibold text-cyan-300">{log.verifier_type}</span>
                        <span className="ml-2 text-slate-300">{log.details}</span>
                      </div>
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                        {log.result}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
