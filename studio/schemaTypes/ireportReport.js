// Afia iReports: a reader's report against a published iReport.
// Field names must match api/ireports.js exactly.
export const ireportReport = {
  name: "ireportReport",
  title: "iReport report",
  type: "document",
  fields: [
    { name: "targetId", title: "Reported post ID", type: "string" },
    { name: "reporterId", title: "Reporter ID", type: "string", readOnly: true },
    { name: "reason", title: "Reason", type: "text", rows: 3 },
    { name: "createdAt", title: "Reported at", type: "datetime", readOnly: true },
  ],
  preview: {
    select: { title: "targetId", subtitle: "reason" },
  },
};
