const API_BASE = "/api";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(options?.headers || {}) },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getHealth: () => request<any>("/health"),
  getOverview: () => request<any>("/overview"),
  getCourseGrades: (courseKey: string) => request<any>(`/courses/${courseKey}/grades`),

  // Lecturer Gasless preparation + Relayer
  prepareAnchor: (body: {
    courseKey: string;
    signerAddress: string;
    grades: Array<{ studentId: string; scoreScaled: number }>;
  }) => request<any>("/lecturer/prepare-anchor", { method: "POST", body: JSON.stringify(body) }),

  prepareAppeal: (body: {
    courseKey: string;
    signerAddress: string;
    studentId: string;
    newScoreScaled: number;
    reason: string;
  }) => request<any>("/lecturer/prepare-appeal", { method: "POST", body: JSON.stringify(body) }),

  relayForward: (body: { request: any; syncMeta?: any }) =>
    request<any>("/relayer/forward", { method: "POST", body: JSON.stringify(body) }),

  // Admin / Ministry / Dean
  registerInstitution: (body: { code: string; name: string; domain: string; did?: string }) =>
    request<any>("/admin/institutions", { method: "POST", body: JSON.stringify(body) }),

  createCourse: (body: {
    institutionCode: string;
    semester: string;
    courseCode: string;
    courseName: string;
    lecturerAddress?: string;
  }) => request<any>("/admin/courses", { method: "POST", body: JSON.stringify(body) }),

  lockCourse: (courseKey: string) =>
    request<any>(`/admin/courses/${courseKey}/lock`, { method: "POST" }),

  deanApproveAppeal: (appealId: number) =>
    request<any>(`/admin/appeals/${appealId}/dean-approve`, { method: "POST" }),

  adminApproveAppeal: (appealId: number) =>
    request<any>(`/admin/appeals/${appealId}/admin-approve`, { method: "POST" }),

  rejectAppeal: (appealId: number, reason: string) =>
    request<any>(`/admin/appeals/${appealId}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  issueSbt: (body: { studentId: string; credType: number; title?: string; recipientWallet?: string }) =>
    request<any>("/admin/sbt/issue", { method: "POST", body: JSON.stringify(body) }),

  revokeSbt: (tokenId: number, reason: string) =>
    request<any>(`/admin/sbt/${tokenId}/revoke`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  reissueSbt: (tokenId: number, newRecipient: string) =>
    request<any>(`/admin/sbt/${tokenId}/reissue`, {
      method: "POST",
      body: JSON.stringify({ newRecipient }),
    }),

  // Student
  getStudent: (studentId: string) => request<any>(`/students/${studentId}`),

  generateVC: (studentId: string, hiddenCourseCodes: string[]) =>
    request<any>(`/students/${studentId}/vc`, {
      method: "POST",
      body: JSON.stringify({ hiddenCourseCodes }),
    }),

  createShareLink: (studentId: string, hiddenCourseCodes: string[], ttlHours: number) =>
    request<any>(`/students/${studentId}/share-link`, {
      method: "POST",
      body: JSON.stringify({ hiddenCourseCodes, ttlHours }),
    }),

  resolveShareLink: (token: string) => request<any>(`/share/${token}`),

  logVerification: (body: {
    studentId: string;
    verifierType: string;
    result: string;
    details: string;
  }) => request<any>("/verify/log", { method: "POST", body: JSON.stringify(body) }),
};
