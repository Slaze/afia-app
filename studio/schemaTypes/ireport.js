// Afia iReports: community report document.
// Field names must match api/ireports.js exactly.
export const ireport = {
  name: "ireport",
  title: "iReport",
  type: "document",
  fields: [
    { name: "title", title: "Headline", type: "string" },
    { name: "body", title: "Details", type: "text", rows: 5 },
    { name: "location", title: "Location", type: "string" },
    {
      name: "category",
      title: "Category",
      type: "string",
      initialValue: "News",
      options: {
        list: ["News", "Event", "Traffic", "Weather", "Sport", "Community", "Other"],
      },
    },
    { name: "authorId", title: "Author ID", type: "string", readOnly: true },
    { name: "authorName", title: "Reporter name", type: "string", readOnly: true },
    { name: "image", title: "Photo", type: "image", options: { hotspot: true } },
    {
      name: "status",
      title: "Moderation status",
      type: "string",
      initialValue: "pending",
      options: {
        list: ["pending", "approved", "rejected"],
        layout: "radio",
      },
    },
    { name: "createdAt", title: "Submitted at", type: "datetime", readOnly: true },
    { name: "publishedAt", title: "Published at", type: "datetime" },
  ],
  orderings: [
    {
      title: "Pending first",
      name: "pendingFirst",
      by: [{ field: "status", direction: "asc" }, { field: "createdAt", direction: "asc" }],
    },
  ],
  preview: {
    select: { title: "title", subtitle: "status", media: "image" },
  },
};
