import { useEffect, useState } from "react";
import { Zap, Upload, FileSpreadsheet, Send, ShieldAlert, CheckCircle2, ExternalLink } from "lucide-react";
import { api } from "../lib/api";
import { signGaslessForwardRequest } from "../lib/eip712";
import { getTxUrl } from "../lib/explorer";

interface LecturerPortalProps {
  overview: any;
  health: any;
  metamaskSigner: any;
  metamaskAddress: string | null;
  onRefresh: () => Promise<void>;
}

export function LecturerPortal({
  overview,
  health,
  metamaskSigner,
  metamaskAddress,
  onRefresh,
}: LecturerPortalProps) {
  const [subTab, setSubTab] = useState<"anchor" | "appeal">("anchor");
  const [signMode, setSignMode] = useState<"demo-zero-eth" | "metamask">("demo-zero-eth");
  const [selectedCourseKey, setSelectedCourseKey] = useState<string>("");
  const [csvText, setCsvText] = useState(
    "22520001,9.50\n22520002,8.40\n22520003,7.90\n22520004,8.85\n22520005,9.10"
  );
  const [busy, setBusy] = useState(false);
  const [resultBox, setResultBox] = useState<any>(null);
  const [errorBox, setErrorBox] = useState<string | null>(null);

  // Appeal state
  const [appealCourseKey, setAppealCourseKey] = useState("");
  const [courseGrades, setCourseGrades] = useState<any[]>([]);
  const [appealStudentId, setAppealStudentId] = useState("22520001");
  const [appealNewScore, setAppealNewScore] = useState("9.80");
  const [appealReason, setAppealReason] = useState(
    "Chấm phúc khảo bài thi cuối kỳ: cộng thiếu 0.30 điểm câu thiết kế Smart Contract."
  );

  const courses: any[] = overview?.courses || [];

  useEffect(() => {
    if (!selectedCourseKey && courses.length > 0) {
      const unlocked = courses.find((c) => !c.locked);
      setSelectedCourseKey((unlocked || courses[0]).courseKey);
    }
    if (!appealCourseKey && courses.length > 0) {
      const locked = courses.find((c) => c.locked);
      setAppealCourseKey((locked || courses[0]).courseKey);
    }
  }, [courses, selectedCourseKey, appealCourseKey]);

  useEffect(() => {
    if (!appealCourseKey) return;
    api
      .getCourseGrades(appealCourseKey)
      .then((res) => {
        setCourseGrades(res.grades || []);
        if (res.grades?.length > 0) {
          setAppealStudentId(res.grades[0].student_id);
        }
      })
      .catch(() => {});
  }, [appealCourseKey]);

  function getActiveSignerAddress() {
    if (signMode === "metamask" && metamaskAddress) return metamaskAddress;
    return health?.demoAccounts?.gaslessLecturer;
  }

  function parseCsvGrades() {
    return csvText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [studentId, rawScore] = line.split(/[,\t;]+/).map((s) => s.trim());
        const num = Number(rawScore);
        if (!studentId || Number.isNaN(num) || num < 0 || num > 10) {
          throw new Error(`Dòng CSV không hợp lệ: "${line}" (Định dạng: MSSV,Điểm 0-10)`);
        }
        return { studentId, scoreScaled: Math.round(num * 100) };
      });
  }

  function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "")
        .split(/\r?\n/)
        .filter((l) => l.trim() && !l.toLowerCase().startsWith("mssv") && !l.toLowerCase().startsWith("student"))
        .join("\n");
      setCsvText(text);
    };
    reader.readAsText(file);
  }

  async function handleGaslessAnchor() {
    setBusy(true);
    setErrorBox(null);
    setResultBox(null);
    try {
      const signerAddress = getActiveSignerAddress();
      if (!signerAddress) throw new Error("Chưa xác định ví ký EIP-712.");
      const grades = parseCsvGrades();

      // 1. Backend builds salted Merkle Tree, pins manifest to IPFS, returns EIP-712 request
      const prepared = await api.prepareAnchor({
        courseKey: selectedCourseKey,
        signerAddress,
        grades,
      });

      // 2. Client signs EIP-712 off-chain (0 ETH!)
      const signedRequest = await signGaslessForwardRequest(
        prepared,
        signMode === "metamask" && metamaskSigner
          ? { mode: "metamask", signer: metamaskSigner }
          : {
              mode: "demo-zero-eth",
              privateKey: health.demoAccounts.gaslessLecturerPrivateKey,
            }
      );

      // 3. Relayer verifies EIP-712 & pays gas to execute on EduForwarder
      const relayed = await api.relayForward({
        request: signedRequest,
        syncMeta: {
          action: "anchorCourseGrades",
          courseKey: selectedCourseKey,
          merkleRoot: prepared.merkleRoot,
          pdfHash: prepared.pdfHash,
          ipfsCid: prepared.ipfsCid,
          entries: prepared.entries,
        },
      });

      setResultBox({
        kind: "anchor",
        merkleRoot: prepared.merkleRoot,
        ipfsCid: prepared.ipfsCid,
        studentCount: grades.length,
        signature: signedRequest.signature,
        ...relayed,
      });
      await onRefresh();
    } catch (err: any) {
      setErrorBox(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleGaslessAppeal() {
    setBusy(true);
    setErrorBox(null);
    setResultBox(null);
    try {
      const signerAddress = getActiveSignerAddress();
      const scoreNum = Number(appealNewScore);
      if (Number.isNaN(scoreNum) || scoreNum < 0 || scoreNum > 10) {
        throw new Error("Điểm phúc khảo phải nằm trong [0.00, 10.00]");
      }
      const prepared = await api.prepareAppeal({
        courseKey: appealCourseKey,
        signerAddress,
        studentId: appealStudentId,
        newScoreScaled: Math.round(scoreNum * 100),
        reason: appealReason,
      });

      const signedRequest = await signGaslessForwardRequest(
        prepared,
        signMode === "metamask" && metamaskSigner
          ? { mode: "metamask", signer: metamaskSigner }
          : {
              mode: "demo-zero-eth",
              privateKey: health.demoAccounts.gaslessLecturerPrivateKey,
            }
      );

      const relayed = await api.relayForward({
        request: signedRequest,
        syncMeta: {
          action: "proposeGradeAppeal",
          courseKey: appealCourseKey,
          studentId: appealStudentId,
          oldScore: prepared.oldScore,
          newScore: prepared.newScore,
          reason: appealReason,
          reasonCid: prepared.reasonCid,
          newMerkleRoot: prepared.newMerkleRoot,
          updatedEntries: prepared.updatedEntries,
        },
      });

      setResultBox({
        kind: "appeal",
        oldScore: prepared.oldScore,
        newScore: prepared.newScore,
        reasonCid: prepared.reasonCid,
        signature: signedRequest.signature,
        ...relayed,
      });
      await onRefresh();
    } catch (err: any) {
      setErrorBox(err.message);
    } finally {
      setBusy(false);
    }
  }

  const selectedCourseObj = courses.find((c) => c.courseKey === selectedCourseKey);

  return (
    <div className="space-y-6">
      {/* Header + 0-ETH Badge */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-slate-900 to-slate-900 p-5 md:flex-row md:items-center">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
            <Zap className="h-3.5 w-3.5" /> Gasless EIP-712 / ERC-2771 Relayer Enabled
          </div>
          <h1 className="mt-2 text-2xl font-bold text-white">Portal Giảng viên (0 ETH)</h1>
          <p className="text-sm text-slate-300">
            Giảng viên ký chữ ký số <strong>EIP-712</strong> ngay trên trình duyệt — không cần mua ETH. Relayer nhà trường xác thực chữ ký và tài trợ phí Gas.
          </p>
        </div>

        <div className="rounded-xl border border-amber-500/30 bg-slate-950/80 p-3.5 text-xs">
          <div className="text-slate-400">Số dư ví Giảng viên Gasless</div>
          <div className="font-mono text-xl font-bold text-amber-300">
            {Number(health?.gaslessLecturer?.balanceEth ?? 0).toFixed(4)} ETH
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-500">
            {health?.gaslessLecturer?.address?.slice(0, 12)}...
            {health?.gaslessLecturer?.address?.slice(-8)}
          </div>
          <div className="mt-2 flex gap-1.5">
            <button
              onClick={() => setSignMode("demo-zero-eth")}
              className={`rounded px-2 py-1 text-[11px] font-medium ${
                signMode === "demo-zero-eth"
                  ? "bg-amber-500 text-slate-950"
                  : "bg-slate-800 text-slate-300"
              }`}
            >
              Ký Demo 0-ETH
            </button>
            <button
              onClick={() => setSignMode("metamask")}
              disabled={!metamaskAddress}
              className={`rounded px-2 py-1 text-[11px] font-medium disabled:opacity-40 ${
                signMode === "metamask"
                  ? "bg-amber-500 text-slate-950"
                  : "bg-slate-800 text-slate-300"
              }`}
            >
              Ký bằng MetaMask
            </button>
          </div>
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="flex gap-2">
        <button
          onClick={() => {
            setSubTab("anchor");
            setErrorBox(null);
            setResultBox(null);
          }}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
            subTab === "anchor"
              ? "bg-emerald-500 text-slate-950"
              : "border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800"
          }`}
        >
          <FileSpreadsheet className="h-4 w-4" /> Nhập điểm Lô (CSV → Merkle Root)
        </button>
        <button
          onClick={() => {
            setSubTab("appeal");
            setErrorBox(null);
            setResultBox(null);
          }}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
            subTab === "appeal"
              ? "bg-sky-500 text-slate-950"
              : "border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800"
          }`}
        >
          <ShieldAlert className="h-4 w-4" /> Đề xuất Phúc khảo (Môn đã khóa)
        </button>
      </div>

      {subTab === "anchor" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400">
                Chọn lớp học phần
              </label>
              <select
                value={selectedCourseKey}
                onChange={(e) => setSelectedCourseKey(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                {courses.map((c) => (
                  <option key={c.courseKey} value={c.courseKey}>
                    {c.courseCode} — {c.courseName} ({c.locked ? "ĐÃ KHÓA SỔ" : "Đang mở"})
                  </option>
                ))}
              </select>
              {selectedCourseObj?.locked && (
                <p className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-xs text-rose-300">
                  Môn này đã khóa sổ! Nếu bạn bấm nộp điểm, Smart Contract sẽ <strong>Revert (CourseAlreadyLocked)</strong> — rất hay để demo khả năng chống sửa điểm trái phép!
                </p>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-400">
                  Bảng điểm CSV (MSSV, Điểm thang 10)
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setCsvText(
                        Array.from({ length: 10 }, (_, i) => `225200${String(i + 1).padStart(2, "0")},${(7.2 + ((i * 27) % 28) / 10).toFixed(2)}`).join(
                          "\n"
                        )
                      )
                    }
                    className="rounded bg-slate-800 px-2 py-1 text-[11px] text-emerald-300 hover:bg-slate-700"
                  >
                    + Load mẫu 10 SV
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700">
                    <Upload className="h-3 w-3" /> Upload .CSV
                    <input type="file" accept=".csv,.txt" onChange={handleCsvFileUpload} className="hidden" />
                  </label>
                </div>
              </div>
              <textarea
                rows={7}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-emerald-200"
              />
            </div>

            <button
              disabled={busy || !selectedCourseKey}
              onClick={handleGaslessAnchor}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              <Zap className="h-4 w-4" />
              {busy ? "Đang ký EIP-712 & Relayer gửi lên Blockchain..." : "Ký EIP-712 & Nộp điểm On-Chain (0 ETH)"}
            </button>
          </div>

          {/* Live Cryptographic Receipt */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <h3 className="mb-3 font-bold text-white">Biên nhận Giao dịch Gasless (EIP-712)</h3>
            {errorBox && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-300">
                <strong>Smart Contract / Relayer từ chối:</strong> {errorBox}
              </div>
            )}
            {resultBox?.kind === "anchor" ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center gap-2 rounded-lg bg-emerald-500/15 p-3 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  Đã neo Merkle Root cho {resultBox.studentCount} sinh viên thành công — Giảng viên tốn 0 ETH!
                </div>
                <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px]">
                  <div>
                    <span className="text-slate-500">Signer (0 ETH) : </span>
                    <span className="text-amber-300">{resultBox.signerAddress}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Signer Balance : </span>
                    <span className="text-emerald-400">{resultBox.signerBalanceEth} ETH</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Relayer Sponsor: </span>
                    <span className="text-cyan-300">{resultBox.relayerAddress}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Gas Used (O(1)): </span>
                    <span className="text-white">{resultBox.gasUsed} gas</span>
                  </div>
                  <div>
                    <span className="text-slate-500">TX Hash        : </span>
                    {getTxUrl(resultBox.txHash) ? (
                      <a
                        href={getTxUrl(resultBox.txHash)!}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 break-all text-emerald-300 underline hover:text-emerald-200"
                      >
                        {resultBox.txHash} <ExternalLink className="inline h-3 w-3" />
                      </a>
                    ) : (
                      <span className="break-all text-emerald-300">{resultBox.txHash}</span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-500">Merkle Root    : </span>
                    <span className="break-all text-violet-300">{resultBox.merkleRoot}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">IPFS Manifest  : </span>
                    <span className="break-all text-slate-300">{resultBox.ipfsCid}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">EIP-712 Sig    : </span>
                    <span className="break-all text-slate-400">
                      {resultBox.signature.slice(0, 48)}...
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              !errorBox && (
                <div className="rounded-lg border border-dashed border-slate-700 p-8 text-center text-xs text-slate-400">
                  Chọn môn <strong>PE012 (Đang mở)</strong> rồi bấm nút <em>Ký EIP-712 &amp; Nộp điểm</em> để xem Relayer tài trợ Gas cho ví 0 ETH.
                  <br />
                  <br />
                  Hoặc chọn môn <strong>NT547 (Đã khóa sổ)</strong> để thử tấn công ghi đè và chứng kiến Smart Contract tự động chặn!
                </div>
              )
            )}
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Chọn môn học đã khóa sổ</label>
              <select
                value={appealCourseKey}
                onChange={(e) => setAppealCourseKey(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                {courses.map((c) => (
                  <option key={c.courseKey} value={c.courseKey}>
                    {c.courseCode} — {c.courseName} ({c.locked ? "Đã khóa ✓" : "Chưa khóa"})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Chọn sinh viên phúc khảo</label>
              <select
                value={appealStudentId}
                onChange={(e) => setAppealStudentId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                {courseGrades.map((g) => (
                  <option key={g.student_id} value={g.student_id}>
                    {g.student_id} — {g.full_name} (Điểm hiện tại: {(g.score_scaled / 100).toFixed(2)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Điểm mới sau phúc khảo (thang 10)</label>
              <input
                type="number"
                step="0.05"
                min="0"
                max="10"
                value={appealNewScore}
                onChange={(e) => setAppealNewScore(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Lý do &amp; Minh chứng (sẽ Pin lên IPFS)</label>
              <textarea
                rows={3}
                value={appealReason}
                onChange={(e) => setAppealReason(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-xs text-white"
              />
            </div>
            <button
              disabled={busy || !appealCourseKey}
              onClick={handleGaslessAppeal}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 py-3 text-sm font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {busy ? "Đang gửi Đề xuất Gasless..." : "Bước 1: Ký EIP-712 Đề xuất Phúc khảo (0 ETH)"}
            </button>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <h3 className="mb-3 font-bold text-white">Kết quả Đề xuất Phúc khảo</h3>
            {errorBox && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-300">
                {errorBox}
              </div>
            )}
            {resultBox?.kind === "appeal" ? (
              <div className="space-y-3 text-xs">
                <div className="rounded-lg bg-sky-500/15 p-3 font-semibold text-sky-300">
                  Đã tạo hồ sơ phúc khảo on-chain: {(resultBox.oldScore / 100).toFixed(2)} →{" "}
                  {(resultBox.newScore / 100).toFixed(2)}!
                  <br />
                  Hãy chuyển sang <strong>Portal Quản trị</strong> để <strong>Trưởng khoa</strong> và{" "}
                  <strong>Phòng Đào tạo</strong> phê duyệt 2 cấp.
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
                  <div>TX Hash: {resultBox.txHash}</div>
                  <div>IPFS Evidence CID: {resultBox.reasonCid}</div>
                  <div>Signer (0 ETH): {resultBox.signerAddress}</div>
                </div>
              </div>
            ) : (
              !errorBox && (
                <div className="rounded-lg border border-dashed border-slate-700 p-8 text-center text-xs text-slate-400">
                  Khi môn học đã khóa sổ, giảng viên tạo đề xuất phúc khảo bằng chữ ký EIP-712 (0 ETH). Điểm chỉ thay đổi khi cả <strong>Trưởng khoa</strong> và <strong>Phòng Đào tạo</strong> phê duyệt.
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
