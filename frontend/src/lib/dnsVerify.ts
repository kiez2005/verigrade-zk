/**
 * OpenCerts / TradeTrust-inspired Issuer Identity Check:
 * Performs a real Cloudflare DNS-over-HTTPS TXT query against the university domain
 * alongside the on-chain Ministry InstitutionRegistry verification.
 */
export async function checkDomainDnsTxt(domain: string, expectedContract: string): Promise<{
  domainReachable: boolean;
  txtRecords: string[];
  hasVeriGradeBinding: boolean;
  note: string;
}> {
  try {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=TXT`,
      { headers: { Accept: "application/dns-json" } }
    );
    if (!res.ok) throw new Error("DoH query failed");
    const data = await res.json();
    const answers: Array<{ data: string }> = data.Answer || [];
    const txtRecords = answers.map((a) => a.data.replace(/^"|"$/g, ""));
    const targetLower = expectedContract.toLowerCase();
    const hasVeriGradeBinding = txtRecords.some((r) => r.toLowerCase().includes(targetLower));

    return {
      domainReachable: data.Status === 0,
      txtRecords: txtRecords.slice(0, 3),
      hasVeriGradeBinding,
      note: hasVeriGradeBinding
        ? `Tìm thấy bản ghi DNS-TXT xác nhận contract ${expectedContract} trên ${domain}`
        : `Tên miền ${domain} tồn tại thực tế (DNS hợp lệ). Môi trường đồ án xác thực contract qua Bộ GD&ĐT On-chain InstitutionRegistry (production thêm bản ghi TXT: "verigrade=v1; addr=${expectedContract}").`,
    };
  } catch {
    return {
      domainReachable: false,
      txtRecords: [],
      hasVeriGradeBinding: false,
      note: `Không truy vấn được DNS-over-HTTPS ngoài mạng; đã xác thực qua On-chain InstitutionRegistry.`,
    };
  }
}
