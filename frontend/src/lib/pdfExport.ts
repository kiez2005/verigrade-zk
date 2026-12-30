import { jsPDF } from "jspdf";
import QRCode from "qrcode";

export async function sha256BufferHex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const bytes = new Uint8Array(digest);
  return (
    "0x" +
    Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
  );
}

/**
 * Generates a tamper-evident Academic Transcript PDF with embedded QR code
 * and blockchain metadata, returning both the downloaded filename and its SHA-256 hash.
 */
export async function exportTamperEvidentTranscriptPdf(params: {
  institutionName: string;
  institutionDomain: string;
  studentId: string;
  fullName: string;
  gpa: string;
  courses: Array<{ courseCode: string; courseName: string; semester: string; scoreScaled: number }>;
  verifyUrl: string;
  gradeRegistryAddress: string;
  zkCommitment: string;
}): Promise<{ filename: string; pdfSha256: string }> {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const qrDataUrl = await QRCode.toDataURL(params.verifyUrl, { width: 130, margin: 1 });

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 595, 95, "F");
  doc.setTextColor(52, 211, 153);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("VERIGRADE ZK — BLOCKCHAIN ACADEMIC TRANSCRIPT", 40, 42);
  doc.setTextColor(203, 213, 225);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Issuer Domain: ${params.institutionDomain} | W3C Verifiable Credential 2.0`, 40, 62);
  doc.text(`Smart Contract: ${params.gradeRegistryAddress}`, 40, 78);

  // QR Code
  doc.addImage(qrDataUrl, "PNG", 455, 110, 100, 100);

  // Student Info
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("STUDENT INFORMATION", 40, 130);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`Student ID : ${params.studentId}`, 40, 152);
  doc.text(`Full Name  : ${params.fullName.normalize("NFD").replace(/[\u0300-\u036f]/g, "")}`, 40, 170);
  doc.text(`GPA (4.00) : ${params.gpa}`, 40, 188);
  doc.text(`ZK Commit  : ${params.zkCommitment.slice(0, 36)}...`, 40, 206);

  // Courses Table Header
  let y = 248;
  doc.setFillColor(241, 245, 249);
  doc.rect(40, y - 16, 515, 24, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("CODE", 50, y);
  doc.text("SEMESTER", 130, y);
  doc.text("COURSE TITLE", 240, y);
  doc.text("SCORE (10)", 485, y);

  y += 22;
  doc.setFont("helvetica", "normal");
  for (const c of params.courses) {
    const asciiTitle = c.courseName.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    doc.text(c.courseCode, 50, y);
    doc.text(c.semester, 130, y);
    doc.text(asciiTitle.slice(0, 38), 240, y);
    doc.setFont("helvetica", "bold");
    doc.text((c.scoreScaled / 100).toFixed(2), 495, y);
    doc.setFont("helvetica", "normal");
    doc.setDrawColor(226, 232, 240);
    doc.line(40, y + 8, 555, y + 8);
    y += 24;
  }

  // Footer
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(
    "Scan QR code or drop the accompanying .edugrade.json file at VeriGrade Public Verifier.",
    40,
    770
  );
  doc.text(`Verify URL: ${params.verifyUrl}`, 40, 785);

  const arrayBuffer = doc.output("arraybuffer");
  const pdfSha256 = await sha256BufferHex(arrayBuffer);
  const filename = `VeriGrade_Transcript_${params.studentId}.pdf`;
  doc.save(filename);

  return { filename, pdfSha256 };
}
