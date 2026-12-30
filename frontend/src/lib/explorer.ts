import deployment from "../contracts/deployment.json";

export function getExplorerBaseUrl(): string {
  const dep = deployment as any;
  if (dep.explorerBaseUrl) return dep.explorerBaseUrl;
  if (dep.chainId === 11155111) return "https://sepolia.etherscan.io";
  return "";
}

export function getTxUrl(txHash: string): string | null {
  const base = getExplorerBaseUrl();
  if (!base || !txHash) return null;
  return `${base}/tx/${txHash}`;
}

export function getAddressUrl(address: string, showCode = true): string | null {
  const base = getExplorerBaseUrl();
  if (!base || !address) return null;
  return `${base}/address/${address}${showCode ? "#code" : ""}`;
}
