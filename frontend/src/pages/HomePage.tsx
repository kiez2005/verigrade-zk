import {
  ShieldCheck,
  Zap,
  Lock,
  EyeOff,
  Award,
  Layers,
  Activity,
  ArrowRight,
  Cpu,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";
import { getAddressUrl, getTxUrl } from "../lib/explorer";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import gasBenchmark from "../data/gasBenchmark.json";

interface HomePageProps {
  health: any;
  overview: any;
  onNavigate: (tab: "home" | "admin" | "lecturer" | "student" | "verifier") => void;
}

export function HomePage({ health, overview, onNavigate }: HomePageProps) {
  const innovations = [
    {
      icon: EyeOff,
      color: "text-violet-400 bg-violet-500/10 border-violet-500/30",
      title: "Zero-Knowledge Proof (Circom + Groth16)",
      desc: "Chứng minh GPA ≥ 3.20 trực tiếp trên Smart Contract mà không tiết lộ GPA thật (sinh proof WASM ngay trên trình duyệt).",
      badge: "ZK-SNARK On-Chain",
      target: "student" as const,
    },
    {
      icon: Zap,
      color: "text-amber-400 bg-amber-500/10 border-amber-500/30",
      title: "Gasless Meta-Transactions (EIP-712 + ERC-2771)",
      desc: "Giảng viên giữ ví 0 ETH vẫn ký nộp điểm & đề xuất phúc khảo an toàn; Relayer nhà trường tài trợ 100% phí Gas.",
      badge: "0 ETH Lecturer UX",
      target: "lecturer" as const,
    },
    {
      icon: Layers,
      color: "text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
      title: "Merkle Tree Anchoring & Ẩn môn chọn lọc",
      desc: "Gộp hàng trăm điểm vào 1 Merkle Root (giảm 98.29% Gas) và hỗ trợ xuất file W3C VC 2.0 ẩn từng môn học chuẩn OpenCerts.",
      badge: "-98.29% Gas",
      target: "verifier" as const,
    },
    {
      icon: Lock,
      color: "text-sky-400 bg-sky-500/10 border-sky-500/30",
      title: "Phúc khảo Đa cấp & Audit Trail Bất biến",
      desc: "Khóa sổ chống ghi đè trực tiếp. Mọi sửa điểm phải qua chuỗi: Giảng viên đề xuất → Trưởng khoa → Phòng Đào tạo duyệt.",
      badge: "Anti-Collusion",
      target: "admin" as const,
    },
    {
      icon: Award,
      color: "text-rose-400 bg-rose-500/10 border-rose-500/30",
      title: "Soulbound Token (ERC-5192) & Bitmap Revocation",
      desc: "Chứng chỉ/OpenBadges 3.0 gắn chặt ví (không chuyển nhượng), thu hồi tiết kiệm 87.56% Gas bằng Bitmap & cấp lại khi mất ví.",
      badge: "ERC-5192 + Bitmap",
      target: "admin" as const,
    },
    {
      icon: ShieldCheck,
      color: "text-cyan-400 bg-cyan-500/10 border-cyan-500/30",
      title: "Đa trường + DNS-TXT + UUPS Upgradeable Proxy",
      desc: "Chống giả mạo Smart Contract trường qua Bộ GD&ĐT Registry + DNS-TXT; kiến trúc UUPS Proxy cho phép nâng cấp không mất dữ liệu.",
      badge: "UUPS v" + (health?.registryVersion || "1.0.0"),
      target: "verifier" as const,
    },
  ];

  const gradeChartData = gasBenchmark.gradeAnchoring.map((row) => ({
    name: `${row.students} SV`,
    "Naive (Từng TX)": row.naiveSingleGas,
    "Batch Struct": row.naiveBatchGas,
    "VeriGrade Merkle": row.merkleAnchorGas,
  }));

  const revocationChartData = gasBenchmark.revocation.map((row) => ({
    name: `${row.count} Chứng chỉ`,
    "Naive Bool Mapping": row.naiveMappingGas,
    "VeriGrade Bitmap": row.bitmapGas,
  }));

  return (
    <div className="space-y-8">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 p-6 md:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <Cpu className="h-3.5 w-3.5" />
              Đồ án Cuối kỳ Lập trình Blockchain • Solidity 0.8.28 • Circom Groth16 • W3C VC 2.0
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white md:text-4xl">
              VeriGrade <span className="text-emerald-400">ZK</span> — Quản lý & Xác thực Điểm số Học tập trên Blockchain
            </h1>
            <p className="text-sm leading-relaxed text-slate-300 md:text-base">
              Giải quyết triệt để 6 bài toán thực tế: <strong>chi phí Gas</strong> (Merkle Tree &amp; Bitmap),{" "}
              <strong>quyền riêng tư</strong> (Zero-Knowledge Proof &amp; Selective Disclosure),{" "}
              <strong>trải nghiệm 0 ETH</strong> (EIP-712 Relayer), <strong>chống thông đồng sửa điểm</strong> (Multi-Approval),{" "}
              <strong>chống giả mạo trường</strong> (InstitutionRegistry + DNS-TXT) và <strong>chứng chỉ Soulbound ERC-5192</strong>.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                onClick={() => onNavigate("lecturer")}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                Demo Nhập điểm 0 ETH <ArrowRight className="h-4 w-4" />
              </button>
              <button
                onClick={() => onNavigate("student")}
                className="inline-flex items-center gap-2 rounded-lg border border-violet-500/50 bg-violet-500/15 px-4 py-2.5 text-sm font-semibold text-violet-200 transition hover:bg-violet-500/25"
              >
                Demo ZK-SNARK GPA Proof
              </button>
              <button
                onClick={() => onNavigate("verifier")}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:bg-slate-700"
              >
                Trang Xác thực Công khai (0 MetaMask)
              </button>
            </div>
          </div>

          {/* Live Telemetry Card */}
          <div className="w-full rounded-xl border border-slate-800 bg-slate-950/80 p-4 lg:w-80">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Trạng thái Mạng Live
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-400">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                {health ? `Chain #${health.chainId}` : "Đang kết nối..."}
              </span>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Block hiện tại</span>
                <span className="font-mono text-slate-200">#{health?.blockNumber ?? "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">UUPS Proxy Version</span>
                <span className="font-mono text-cyan-300">v{health?.registryVersion ?? "1.0.0"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Ví Giảng viên (Gasless)</span>
                <span className="font-mono font-bold text-amber-300">
                  {Number(health?.gaslessLecturer?.balanceEth ?? 0).toFixed(4)} ETH
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Ví Relayer (Tài trợ Gas)</span>
                <span className="font-mono text-emerald-300">
                  {Number(health?.relayer?.balanceEth ?? 0).toFixed(2)} ETH
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Trường / Học phần / SBT</span>
                <span className="font-mono text-slate-200">
                  {overview?.institutions?.length ?? 0} / {overview?.courses?.length ?? 0} /{" "}
                  {overview?.sbts?.length ?? 0}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">IPFS Storage</span>
                <span className="font-mono text-slate-300">{health?.ipfsMode ?? "—"}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 6 Innovations Grid */}
      <div>
        <h2 className="mb-4 text-lg font-bold text-white">6 Công nghệ &amp; Cải tiến Nâng cao</h2>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {innovations.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.title}
                onClick={() => onNavigate(item.target)}
                className="group flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-5 text-left transition hover:border-slate-700 hover:bg-slate-900"
              >
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <div className={`rounded-lg border p-2 ${item.color}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-full bg-slate-800 px-2.5 py-0.5 font-mono text-xs text-slate-300">
                      {item.badge}
                    </span>
                  </div>
                  <h3 className="mb-1.5 font-semibold text-white group-hover:text-emerald-300">
                    {item.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-400">{item.desc}</p>
                </div>
                <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                  Mở demo thực tế <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Real EVM Gas Benchmark Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-white">Đo thực nghiệm Gas: Nhập điểm học phần</h3>
              <p className="text-xs text-slate-400">
                So sánh số liệu đo trực tiếp trên EVM (O(N) Naive/Batch vs O(1) Merkle Root Anchoring)
              </p>
            </div>
            <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-300">
              Tiết kiệm 98.29%
            </span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={gradeChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: 8 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Naive (Từng TX)" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Batch Struct" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="VeriGrade Merkle" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-white">Đo thực nghiệm Gas: Thu hồi Chứng chỉ</h3>
              <p className="text-xs text-slate-400">
                Naive mapping(uint256 =&gt; bool) vs On-Chain Bitmap (256 chứng chỉ / 1 storage slot)
              </p>
            </div>
            <span className="rounded-lg bg-cyan-500/15 px-2.5 py-1 text-xs font-bold text-cyan-300">
              Tiết kiệm 87.56%
            </span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revocationChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: 8 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Naive Bool Mapping" fill="#fb7185" radius={[4, 4, 0, 0]} />
                <Bar dataKey="VeriGrade Bitmap" fill="#06b6d4" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Live On-Chain Audit Trail */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="mb-4 flex items-center gap-2">
          <Activity className="h-5 w-5 text-emerald-400" />
          <h3 className="font-bold text-white">Nhật ký Bất biến On-Chain (Immutable Audit Trail)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-4">Block</th>
                <th className="py-2 pr-4">Sự kiện</th>
                <th className="py-2 pr-4">Chi tiết</th>
                <th className="py-2 pr-4">Người thực hiện</th>
                <th className="py-2">Transaction Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {(overview?.auditTrail || []).slice(0, 8).map((ev: any, idx: number) => (
                <tr key={idx} className="hover:bg-slate-800/40">
                  <td className="py-2.5 pr-4 font-mono text-slate-300">#{ev.blockNumber}</td>
                  <td className="py-2.5 pr-4">
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" /> {ev.type}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 text-slate-200">{ev.summary}</td>
                  <td className="py-2.5 pr-4 font-mono text-slate-400">
                    {ev.actor.slice(0, 8)}...{ev.actor.slice(-6)}
                  </td>
                  <td className="py-2.5 font-mono text-cyan-400">
                    {getTxUrl(ev.txHash) ? (
                      <a
                        href={getTxUrl(ev.txHash)!}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 underline hover:text-cyan-300"
                      >
                        {ev.txHash.slice(0, 12)}...{ev.txHash.slice(-6)}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span>
                        {ev.txHash.slice(0, 12)}...{ev.txHash.slice(-6)}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Deployed Smart Contracts & Etherscan Links */}
      {health?.addresses && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-white">
              Địa chỉ Smart Contracts On-Chain ({health.network})
            </h3>
            {health.explorerBaseUrl ? (
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                Sepolia Etherscan Live
              </span>
            ) : (
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-400">
                Local Hardhat Node (Deploy Sepolia để mở link Etherscan)
              </span>
            )}
          </div>
          <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {Object.entries(health.addresses).map(([name, addr]) => {
              const url = getAddressUrl(String(addr), true);
              return (
                <div
                  key={name}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-200">{name}</div>
                    <div className="truncate font-mono text-[11px] text-slate-400">
                      {String(addr)}
                    </div>
                  </div>
                  {url && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-2 shrink-0 rounded bg-cyan-500/15 p-1.5 text-cyan-300 hover:bg-cyan-500/25"
                      title="Xem trên Sepolia Etherscan"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
