import { useEffect, useState } from "react";
import {
  ShieldCheck,
  ShieldX,
  Upload,
  EyeOff,
  FileSearch,
  Award,
  AlertTriangle,
  Globe,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { getReadOnlyContracts } from "../lib/contracts";
import { checkDomainDnsTxt } from "../lib/dnsVerify";
import { sha256BufferHex } from "../lib/pdfExport";
import { api } from "../lib/api";
import { GeneratedZkProofBundle } from "../lib/zkProver";

interface VerifierPortalProps {
  initialVc?: any;
  initialZkBundle?: GeneratedZkProofBundle | null;
  initialSbtId?: string;
}

export function VerifierPortal({
  initialVc,
  initialZkBundle,
  initialSbtId,
}: VerifierPortalProps) {
  const [tab, setTab] = useState<"vc" | "zk" | "pdf" | "sbt">(
    initialZkBundle ? "zk" : initialSbtId ? "sbt" : "vc"
  );

  // VC 4-Layer Verification state
  const [vcData, setVcData] = useState<any>(initialVc || null);
  const [vcReport, setVcReport] = useState<any>(null);
  const [vcBusy, setVcBusy] = useState(false);

  // ZK On-chain Verification state
  const [zkJson, setZkJson] = useState<string>(
    initialZkBundle ? JSON.stringify(initialZkBundle, null, 2) : ""
  );
  const [zkOverrideThreshold, setZkOverrideThreshold] = useState<string>("");
  const [zkResult, setZkResult] = useState<any>(null);
  const [zkBusy, setZkBusy] = useState(false);

  // PDF Tamper check state
  const [pdfHashComputed, setPdfHashComputed] = useState<string>("");
  const [pdfCourseKey, setPdfCourseKey] = useState<string>("");
  const [pdfMatchResult, setPdfMatchResult] = useState<null | boolean>(null);
  const [coursesList, setCoursesList] = useState<any[]>([]);

  // SBT Lookup state
  const [sbtTokenId, setSbtTokenId] = useState<string>(initialSbtId || "1");
  const [sbtResult, setSbtResult] = useState<any>(null);

  useEffect(() => {
    api.getOverview().then((ov) => {
      setCoursesList(ov.courses || []);
      if (ov.courses?.length > 0 && !pdfCourseKey) {
        setPdfCourseKey(ov.courses[0].courseKey);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (initialVc) {
      setTab("vc");
      setVcData(initialVc);
      runFourLayerVcVerify(initialVc);
    }
  }, [initialVc]);

  useEffect(() => {
    if (initialZkBundle) {
      setTab("zk");
      const str = JSON.stringify(initialZkBundle, null, 2);
      setZkJson(str);
      setZkOverrideThreshold("");
      runZkOnChainVerify(str, "");
    }
  }, [initialZkBundle]);

  useEffect(() => {
    if (initialSbtId) {
      setTab("sbt");
      setSbtTokenId(initialSbtId);
      runSbtLookup(initialSbtId);
    }
  }, [initialSbtId]);

  /**
   * OpenCerts / TradeTrust 4-Layer Independent On-Chain Verification (0 MetaMask, 0 Gas!)
   */
  async function runFourLayerVcVerify(vc: any) {
    setVcBusy(true);
    setVcReport(null);
    try {
      const { gradeRegistry, institutionRegistry } = getReadOnlyContracts();

      // Layer 1: Document Integrity — verify EVERY disclosed course Merkle Proof directly on-chain!
      const subject = vc.credentialSubject;
      const courseChecks = await Promise.all(
        (subject.disclosedCourses || []).map(async (c: any) => {
          const valid: boolean = await gradeRegistry.verifyGradeInclusion(
            c.courseKey,
            subject.studentIdHash,
            c.scoreScaled,
            c.salt,
            c.merkleProof
          );
          return { ...c, valid };
        })
      );
      const allCoursesValid = courseChecks.length > 0 && courseChecks.every((c) => c.valid);

      // Layer 2: Issuer Identity — On-chain Ministry Registry + Live Cloudflare DNS-TXT lookup!
      const domainValidOnChain: boolean = await institutionRegistry.verifyIssuerDomain(
        vc.issuer.institutionId,
        vc.issuer.domain
      );
      const dnsCheck = await checkDomainDnsTxt(vc.issuer.domain, vc.issuer.registryContract);

      // Layer 3: Issuance & On-Chain Bitmap Revocation Status
      const isRevoked: boolean = await gradeRegistry.isDocumentRevoked(
        vc.credentialStatus?.statusListIndex ?? 0
      );

      // Layer 4: On-Chain ZK Poseidon GPA Commitment Binding
      const onChainComm: bigint = await gradeRegistry.gpaCommitments(
        vc.issuer.institutionId,
        subject.studentIdHash
      );
      const commitmentMatches =
        onChainComm > 0n && onChainComm.toString() === String(vc.zkPrivacy?.gpaCommitment);

      const overallValid = allCoursesValid && domainValidOnChain && !isRevoked && commitmentMatches;

      setVcReport({
        overallValid,
        courseChecks,
        redactedCount: (subject.redactedCourseHashes || []).length,
        domainValidOnChain,
        dnsCheck,
        isRevoked,
        commitmentMatches,
      });

      api
        .logVerification({
          studentId: subject.studentId,
          verifierType: "W3C-VC-4Layer",
          result: overallValid ? "VALID" : "TAMPERED",
          details: `Xác thực ${courseChecks.length} môn (${(subject.redactedCourseHashes || []).length} môn ẩn)`,
        })
        .catch(() => {});
    } catch (err: any) {
      setVcReport({ error: err.message });
    } finally {
      setVcBusy(false);
    }
  }

  function handleVcFileDrop(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        setVcData(parsed);
        runFourLayerVcVerify(parsed);
      } catch {
        setVcReport({ error: "File không đúng định dạng JSON chuẩn W3C VC (.edugrade.json)" });
      }
    };
    reader.readAsText(file);
  }

  function simulateTamperScore() {
    if (!vcData) return;
    const cloned = JSON.parse(JSON.stringify(vcData));
    if (cloned.credentialSubject?.disclosedCourses?.length > 0) {
      // Tamper first course score by +0.10 (10 scaled units)
      cloned.credentialSubject.disclosedCourses[0].scoreScaled = Math.min(
        1000,
        cloned.credentialSubject.disclosedCourses[0].scoreScaled + 10
      );
    }
    setVcData(cloned);
    runFourLayerVcVerify(cloned);
  }

  async function runZkOnChainVerify(jsonStr = zkJson, overrideThreshold = zkOverrideThreshold) {
    setZkBusy(true);
    setZkResult(null);
    try {
      const parsed: GeneratedZkProofBundle = JSON.parse(jsonStr);
      const { gradeRegistry } = getReadOnlyContracts();
      const targetThreshold = overrideThreshold
        ? Math.round(Number(overrideThreshold) * 100)
        : parsed.thresholdScaled;

      const [isValid, anchoredCommitment] = await gradeRegistry.verifyGpaThresholdZK(
        parsed.institutionId,
        parsed.studentIdHash,
        BigInt(targetThreshold),
        parsed.solidityCalldata.pA,
        parsed.solidityCalldata.pB,
        parsed.solidityCalldata.pC
      );

      setZkResult({
        isValid,
        thresholdTested: (targetThreshold / 100).toFixed(2),
        originalThreshold: (parsed.thresholdScaled / 100).toFixed(2),
        anchoredCommitment: anchoredCommitment.toString(),
        studentId: parsed.studentId,
        tamperedThreshold: Boolean(overrideThreshold),
      });

      api
        .logVerification({
          studentId: parsed.studentId,
          verifierType: "ZK-SNARK-OnChain",
          result: isValid ? "VERIFIED" : "REJECTED",
          details: `Xác minh ZK-SNARK GPA ≥ ${(targetThreshold / 100).toFixed(2)}`,
        })
        .catch(() => {});
    } catch (err: any) {
      setZkResult({ error: err.message });
    } finally {
      setZkBusy(false);
    }
  }

  async function handlePdfFileCheck(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const hash = await sha256BufferHex(buf);
    setPdfHashComputed(hash);
    if (pdfCourseKey) {
      const { gradeRegistry } = getReadOnlyContracts();
      const ok: boolean = await gradeRegistry.verifyDocumentPdfHash(pdfCourseKey, hash);
      setPdfMatchResult(ok);
    }
  }

  async function runSbtLookup(tidStr = sbtTokenId) {
    setSbtResult(null);
    try {
      const tid = BigInt(tidStr);
      const { sbt, institutionRegistry } = getReadOnlyContracts();
      const meta = await sbt.getCredentialMeta(tid);
      const owner: string = await sbt.ownerOf(tid);
      const locked: boolean = await sbt.locked(tid);
      const revoked: boolean = await sbt.isRevoked(tid);
      const isValid: boolean = await sbt.isCredentialValid(tid);
      const uri: string = await sbt.tokenURI(tid);
      const inst = await institutionRegistry.getInstitution(meta.institutionId);
      const types = ["SemesterTranscript", "GraduationDiploma", "MicroCredential"];

      setSbtResult({
        tokenId: tidStr,
        owner,
        locked,
        revoked,
        isValid,
        uri,
        credType: types[Number(meta.credType)] || "Credential",
        documentHash: meta.documentHash,
        replacedByTokenId: Number(meta.replacedByTokenId),
        institution: { code: inst.code, name: inst.name, domain: inst.domain, active: inst.active },
      });
    } catch (err: any) {
      setSbtResult({ error: `Không tìm thấy Soulbound Token #${tidStr} trên blockchain.` });
    }
  }

  return (
    <div className="space-y-6">
      {/* Zero-MetaMask Public Notice */}
      <div className="rounded-xl border border-emerald-500/30 bg-gradient-to-r from-emerald-500/10 via-slate-900 to-slate-900 p-5">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-0.5 text-xs font-semibold text-emerald-300">
          <Globe className="h-3.5 w-3.5" /> Zero-MetaMask • 0 Gas • Đọc trực tiếp từ Smart Contract
        </div>
        <h1 className="mt-2 text-2xl font-bold text-white">
          Cổng Xác thực Công khai (Nhà tuyển dụng &amp; Liên thông Tín chỉ)
        </h1>
        <p className="text-sm text-slate-300">
          Xác thực độc lập 4 lớp chuẩn OpenCerts/W3C VC 2.0, kiểm định bằng chứng Groth16 ZK-SNARK on-chain và tra cứu chứng chỉ Soulbound ERC-5192.
        </p>
      </div>

      {/* Verifier Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "vc", label: "1. Kéo-thả .edugrade.json (4 lớp)", icon: ShieldCheck },
          { id: "zk", label: "2. Verify ZK-SNARK GPA On-Chain", icon: EyeOff },
          { id: "pdf", label: "3. Kiểm tra PDF Chống giả mạo", icon: FileSearch },
          { id: "sbt", label: "4. Tra cứu Soulbound SBT (ERC-5192)", icon: Award },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                tab === t.id
                  ? "bg-emerald-500 text-slate-950"
                  : "border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800"
              }`}
            >
              <Icon className="h-4 w-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: W3C VC 2.0 4-LAYER VERIFIER */}
      {tab === "vc" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-700 bg-slate-950/60 p-8 text-center transition hover:border-emerald-500/50">
              <Upload className="mb-2 h-8 w-8 text-emerald-400" />
              <div className="text-sm font-semibold text-white">
                Chọn hoặc kéo-thả file bảng điểm <code>.edugrade.json</code>
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Chuẩn W3C Verifiable Credential 2.0 (Hoạt động ngay cả khi tắt Backend trường)
              </div>
              <input type="file" accept=".json" onChange={handleVcFileDrop} className="hidden" />
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={async () => {
                  const res = await api.generateVC("22520001", ["PE012"]);
                  setVcData(res.vc);
                  runFourLayerVcVerify(res.vc);
                }}
                className="rounded-lg bg-slate-800 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-slate-700"
              >
                Load nhanh VC mẫu (SV 22520001, ẩn PE012)
              </button>
              {vcData && (
                <button
                  onClick={simulateTamperScore}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                >
                  <AlertTriangle className="h-3.5 w-3.5" /> Demo Giả mạo (+0.10 điểm trong JSON)
                </button>
              )}
            </div>

            {vcData && (
              <pre className="max-h-60 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[10px] text-slate-300">
                {JSON.stringify(vcData, null, 2)}
              </pre>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <h3 className="mb-4 font-bold text-white">Kết quả Kiểm định 4 lớp (OpenCerts Standard)</h3>
            {vcBusy && <div className="text-sm text-slate-400">Đang đối chiếu trực tiếp với Smart Contract...</div>}
            {vcReport?.error && (
              <div className="rounded-lg bg-rose-500/15 p-3 text-xs text-rose-300">{vcReport.error}</div>
            )}
            {vcReport && !vcReport.error && (
              <div className="space-y-4">
                <div
                  className={`flex items-center gap-3 rounded-xl border p-4 ${
                    vcReport.overallValid
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                      : "border-rose-500/50 bg-rose-500/15 text-rose-200"
                  }`}
                >
                  {vcReport.overallValid ? (
                    <ShieldCheck className="h-8 w-8 shrink-0 text-emerald-400" />
                  ) : (
                    <ShieldX className="h-8 w-8 shrink-0 text-rose-400" />
                  )}
                  <div>
                    <div className="font-bold">
                      {vcReport.overallValid
                        ? "BẢNG ĐIỂM HỢP LỆ & CHÍNH CHỦ ON-CHAIN"
                        : "PHÁT HIỆN GIẢ MẠO HOẶC CHỨNG CHỈ ĐÃ BỊ THU HỒI!"}
                    </div>
                    <div className="text-xs opacity-90">
                      Sinh viên: {vcData.credentialSubject.fullName} ({vcData.credentialSubject.studentId}) •{" "}
                      {vcReport.redactedCount} môn học được ẩn chọn lọc vì quyền riêng tư.
                    </div>
                  </div>
                </div>

                {/* 4 Layer Checklist */}
                <div className="space-y-2 text-xs">
                  {[
                    {
                      ok: vcReport.courseChecks.every((c: any) => c.valid),
                      title: "Lớp 1 — Document Integrity (Merkle Proof On-Chain)",
                      desc: `${vcReport.courseChecks.filter((c: any) => c.valid).length}/${vcReport.courseChecks.length} môn công khai khớp Merkle Root bất biến.`,
                    },
                    {
                      ok: vcReport.domainValidOnChain,
                      title: `Lớp 2 — Issuer Identity (${vcData.issuer.domain} + DNS-TXT)`,
                      desc: vcReport.dnsCheck.note,
                    },
                    {
                      ok: !vcReport.isRevoked,
                      title: "Lớp 3 — Revocation Status (On-Chain Bitmap)",
                      desc: vcReport.isRevoked
                        ? "Trạng thái Bitmap báo chứng chỉ đã bị thu hồi!"
                        : `Bit #${vcData.credentialStatus.statusListIndex} = 0 (Còn hiệu lực).`,
                    },
                    {
                      ok: vcReport.commitmentMatches,
                      title: "Lớp 4 — ZK GPA Commitment Binding (Poseidon)",
                      desc: "Khớp chính xác cam kết Poseidon GPA đã được trường neo trên blockchain.",
                    },
                  ].map((layer) => (
                    <div
                      key={layer.title}
                      className="flex items-start gap-2.5 rounded-lg border border-slate-800 bg-slate-950/70 p-3"
                    >
                      {layer.ok ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      ) : (
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                      )}
                      <div>
                        <div className="font-semibold text-white">{layer.title}</div>
                        <div className="text-slate-400">{layer.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Per-course Merkle verification details */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-300">Chi tiết từng môn công khai:</div>
                  {vcReport.courseChecks.map((c: any) => (
                    <div
                      key={c.courseKey}
                      className="flex items-center justify-between rounded border border-slate-800 bg-slate-950 px-3 py-2 text-xs"
                    >
                      <span>
                        <strong className="font-mono text-emerald-400">{c.courseCode}</strong> —{" "}
                        {c.courseName}
                      </span>
                      <span className="flex items-center gap-2">
                        <strong className="font-mono text-white">
                          {(c.scoreScaled / 100).toFixed(2)}
                        </strong>
                        {c.valid ? (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            Merkle OK
                          </span>
                        ) : (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                            TAMPERED!
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ON-CHAIN GROTH16 ZK-SNARK VERIFIER */}
      {tab === "zk" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <label className="block text-xs font-semibold text-slate-300">
              Dán gói ZK-SNARK Proof JSON do Sinh viên gửi
            </label>
            <textarea
              rows={10}
              value={zkJson}
              onChange={(e) => setZkJson(e.target.value)}
              placeholder='Dán JSON ZK Proof từ Portal Sinh viên vào đây...'
              className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-[11px] text-violet-200"
            />
            <div className="flex flex-wrap gap-2">
              <button
                disabled={zkBusy || !zkJson}
                onClick={() => {
                  setZkOverrideThreshold("");
                  runZkOnChainVerify(zkJson, "");
                }}
                className="flex-1 rounded-lg bg-violet-500 py-2.5 text-sm font-bold text-white hover:bg-violet-400 disabled:opacity-50"
              >
                {zkBusy ? "Đang gọi Groth16Verifier.sol..." : "Xác minh ZK-SNARK Trực tiếp On-Chain"}
              </button>
              {zkJson && (
                <button
                  disabled={zkBusy}
                  onClick={() => {
                    setZkOverrideThreshold("3.50");
                    runZkOnChainVerify(zkJson, "3.50");
                  }}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                >
                  Thử giả mạo nâng ngưỡng 3.50
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <h3 className="mb-4 font-bold text-white">Kết quả Groth16Verifier.sol (BN254 Pairing)</h3>
            {zkResult?.error && (
              <div className="rounded-lg bg-rose-500/15 p-3 text-xs text-rose-300">{zkResult.error}</div>
            )}
            {zkResult && !zkResult.error ? (
              <div className="space-y-4">
                <div
                  className={`flex items-center gap-3 rounded-xl border p-4 ${
                    zkResult.isValid
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                      : "border-rose-500/50 bg-rose-500/15 text-rose-200"
                  }`}
                >
                  {zkResult.isValid ? (
                    <ShieldCheck className="h-9 w-9 shrink-0 text-emerald-400" />
                  ) : (
                    <ShieldX className="h-9 w-9 shrink-0 text-rose-400" />
                  )}
                  <div>
                    <div className="font-bold">
                      {zkResult.isValid
                        ? `XÁC THỰC THÀNH CÔNG: GPA ≥ ${zkResult.thresholdTested}`
                        : `XÁC THỰC THẤT BẠI (Ngưỡng kiểm tra: ${zkResult.thresholdTested})`}
                    </div>
                    <div className="mt-0.5 text-xs">
                      {zkResult.isValid
                        ? "Smart Contract đã kiểm tra mật mã đường cong Elliptic BN254 khớp với Poseidon Commitment chính chủ của nhà trường. GPA thực tế được giữ BÍ MẬT TUYỆT ĐỐI!"
                        : "Bằng chứng Groth16 không khớp với ngưỡng công khai hoặc không khớp cam kết của trường trên blockchain."}
                    </div>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
                  <div>Student ID : {zkResult.studentId}</div>
                  <div>Public Threshold Tested : {zkResult.thresholdTested}</div>
                  <div>On-Chain Commitment : {zkResult.anchoredCommitment.slice(0, 32)}...</div>
                  <div className="text-violet-400">Actual Student GPA : [ZERO-KNOWLEDGE HIDDEN]</div>
                </div>
              </div>
            ) : (
              !zkResult?.error && (
                <div className="py-10 text-center text-xs text-slate-400">
                  Hãy sang <strong>Portal Sinh viên</strong> → bấm <em>Tạo ZK-SNARK Proof</em> rồi nhấn{" "}
                  <em>Gửi sang Trang Verify On-Chain</em> để kiểm chứng ngay!
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* TAB 3: TAMPER-EVIDENT PDF HASH CHECK */}
      {tab === "pdf" && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="mb-3 font-bold text-white">
            Kiểm tra Tính toàn vẹn File PDF Bảng điểm (SHA-256 On-Chain Anchor)
          </h3>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <select
                value={pdfCourseKey}
                onChange={(e) => setPdfCourseKey(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                {coursesList.map((c) => (
                  <option key={c.courseKey} value={c.courseKey}>
                    {c.courseCode} — {c.courseName} (Hash: {c.pdfHash.slice(0, 14)}...)
                  </option>
                ))}
              </select>
              <label className="flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-slate-700 bg-slate-950/60 p-6 text-center hover:border-emerald-500/50">
                <FileSearch className="mb-2 h-7 w-7 text-cyan-400" />
                <span className="text-xs font-semibold text-white">
                  Chọn file PDF bất kỳ để tính SHA-256 trên trình duyệt &amp; so khớp on-chain
                </span>
                <input type="file" accept=".pdf,*" onChange={handlePdfFileCheck} className="hidden" />
              </label>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs">
              <div className="font-semibold text-slate-300">SHA-256 tính được:</div>
              <div className="mt-1 break-all font-mono text-[11px] text-cyan-300">
                {pdfHashComputed || "Chưa chọn file..."}
              </div>
              {pdfMatchResult !== null && (
                <div
                  className={`mt-4 rounded-lg p-3 font-semibold ${
                    pdfMatchResult
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {pdfMatchResult
                    ? "HỢP LỆ: File PDF trùng khớp 100% với mã băm SHA-256 nhà trường đã neo on-chain!"
                    : "KHÔNG KHỚP: File này đã bị chỉnh sửa hoặc không phải bản PDF gốc của lớp học phần đã chọn!"}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SOULBOUND TOKEN (ERC-5192) LOOKUP */}
      {tab === "sbt" && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="mb-3 font-bold text-white">
            Tra cứu Chứng chỉ Soulbound (ERC-5192) &amp; Liên thông Chuyển đổi Tín chỉ
          </h3>
          <div className="flex max-w-md gap-2">
            <input
              value={sbtTokenId}
              onChange={(e) => setSbtTokenId(e.target.value)}
              placeholder="Nhập Token ID (VD: 1, 2)"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white"
            />
            <button
              onClick={() => runSbtLookup()}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400"
            >
              Tra cứu On-Chain
            </button>
          </div>

          {sbtResult?.error && (
            <div className="mt-4 rounded-lg bg-rose-500/15 p-3 text-xs text-rose-300">
              {sbtResult.error}
            </div>
          )}

          {sbtResult && !sbtResult.error && (
            <div className="mt-4 grid gap-4 rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-xs md:grid-cols-2">
              <div className="space-y-2">
                <div className="text-base font-bold text-white">
                  Soulbound Credential #{sbtResult.tokenId} — {sbtResult.credType}
                </div>
                <div className="flex flex-wrap gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-semibold ${
                      sbtResult.isValid
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {sbtResult.isValid ? "CÒN HIỆU LỰC" : "ĐÃ BỊ THU HỒI (BITMAP)"}
                  </span>
                  <span className="rounded-full bg-violet-500/20 px-2.5 py-0.5 font-mono text-violet-300">
                    ERC-5192 Locked: {String(sbtResult.locked)}
                  </span>
                </div>
                {sbtResult.replacedByTokenId > 0 && (
                  <div className="rounded bg-amber-500/15 p-2 text-amber-200">
                    Chứng chỉ này đã được cấp lại (khôi phục mất ví) sang{" "}
                    <strong>SBT #{sbtResult.replacedByTokenId}</strong>!
                  </div>
                )}
              </div>
              <div className="space-y-1 font-mono text-[11px] text-slate-300">
                <div>Trường cấp : {sbtResult.institution.name} ({sbtResult.institution.domain})</div>
                <div>Chủ sở hữu : {sbtResult.owner}</div>
                <div>IPFS URI : {sbtResult.uri}</div>
                <div>Doc SHA256 : {sbtResult.documentHash.slice(0, 28)}...</div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
