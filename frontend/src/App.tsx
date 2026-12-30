import { useEffect, useState } from "react";
import {
  ShieldCheck,
  LayoutDashboard,
  Building2,
  GraduationCap,
  BookOpenCheck,
  Wallet,
} from "lucide-react";
import { api } from "./lib/api";
import { connectMetaMask } from "./lib/contracts";
import { GeneratedZkProofBundle } from "./lib/zkProver";
import { HomePage } from "./pages/HomePage";
import { AdminPortal } from "./pages/AdminPortal";
import { LecturerPortal } from "./pages/LecturerPortal";
import { StudentPortal } from "./pages/StudentPortal";
import { VerifierPortal } from "./pages/VerifierPortal";

type TabId = "home" | "admin" | "lecturer" | "student" | "verifier";

export default function App() {
  const [tab, setTab] = useState<TabId>("home");
  const [health, setHealth] = useState<any>(null);
  const [overview, setOverview] = useState<any>(null);
  const [backendError, setBackendError] = useState<string | null>(null);

  // MetaMask state (optional — Public Verifier works with 0 MetaMask!)
  const [walletAddr, setWalletAddr] = useState<string | null>(null);
  const [walletBal, setWalletBal] = useState<string | null>(null);
  const [walletSigner, setWalletSigner] = useState<any>(null);

  // Cross-portal demo handoff
  const [handoffVc, setHandoffVc] = useState<any>(null);
  const [handoffZk, setHandoffZk] = useState<GeneratedZkProofBundle | null>(null);
  const [handoffSbtId, setHandoffSbtId] = useState<string | undefined>(undefined);

  async function refreshAll() {
    try {
      const [h, ov] = await Promise.all([api.getHealth(), api.getOverview()]);
      setHealth(h);
      setOverview(ov);
      setBackendError(null);
    } catch (err: any) {
      setBackendError(err.message);
    }
  }

  useEffect(() => {
    refreshAll();
    // Handle deep links: /?share=<token> or /?sbt=<tokenId>
    const params = new URLSearchParams(window.location.search);
    const shareToken = params.get("share");
    const sbtParam = params.get("sbt");
    if (shareToken) {
      api
        .resolveShareLink(shareToken)
        .then((res) => {
          setHandoffVc(res.vc);
          setTab("verifier");
        })
        .catch(() => setTab("verifier"));
    } else if (sbtParam) {
      setHandoffSbtId(sbtParam);
      setTab("verifier");
    }
  }, []);

  async function handleConnectWallet() {
    try {
      const w = await connectMetaMask();
      setWalletAddr(w.address);
      setWalletBal(w.balanceEth);
      setWalletSigner(w.signer);
    } catch (err: any) {
      alert(err.message);
    }
  }

  const navItems: Array<{ id: TabId; label: string; icon: any }> = [
    { id: "home", label: "Tổng quan & Gas", icon: LayoutDashboard },
    { id: "admin", label: "Quản trị / Bộ GD", icon: Building2 },
    { id: "lecturer", label: "Giảng viên (0 ETH)", icon: BookOpenCheck },
    { id: "student", label: "Sinh viên & ZK", icon: GraduationCap },
    { id: "verifier", label: "Xác thực Công khai", icon: ShieldCheck },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button
            onClick={() => setTab("home")}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 font-black text-slate-950">
              VG
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">
                VeriGrade <span className="text-emerald-400">ZK</span>
              </div>
              <div className="text-[11px] text-slate-400">Blockchain Academic Credentials</div>
            </div>
          </button>

          <nav className="flex flex-wrap items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                      : "text-slate-400 hover:bg-slate-900 hover:text-white"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            onClick={handleConnectWallet}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-white"
          >
            <Wallet className="h-3.5 w-3.5 text-emerald-400" />
            {walletAddr
              ? `${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)} (${walletBal} ETH)`
              : "Kết nối MetaMask (Tùy chọn)"}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6">
        {backendError && (
          <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
            <strong>Chưa kết nối được Backend Relayer (port 4000):</strong> {backendError}. Hãy chạy Hardhat node, deploy contracts, rồi khởi động backend.
          </div>
        )}

        {tab === "home" && (
          <HomePage health={health} overview={overview} onNavigate={setTab} />
        )}
        {tab === "admin" && (
          <AdminPortal overview={overview} health={health} onRefresh={refreshAll} />
        )}
        {tab === "lecturer" && (
          <LecturerPortal
            overview={overview}
            health={health}
            metamaskSigner={walletSigner}
            metamaskAddress={walletAddr}
            onRefresh={refreshAll}
          />
        )}
        {tab === "student" && (
          <StudentPortal
            overview={overview}
            onSendZkToVerifier={(bundle) => {
              setHandoffZk(bundle);
              setTab("verifier");
            }}
            onSendVcToVerifier={(vc) => {
              setHandoffVc(vc);
              setTab("verifier");
            }}
          />
        )}
        {tab === "verifier" && (
          <VerifierPortal
            initialVc={handoffVc}
            initialZkBundle={handoffZk}
            initialSbtId={handoffSbtId}
          />
        )}
      </main>
    </div>
  );
}
