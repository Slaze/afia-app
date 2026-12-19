// Afia iReports: Sanity schema types for the station developer to add.
// Project: p9qytxax, dataset: production.
// Paste the two type objects into the station schema types array
// (sanity.config schema.types), deploy the schema, then hand back.
// Field names must match api/ireports.js exactly. No imports needed.

export const ireportTypes = [
  {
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
  },
  {
    name: "ireportReport",
    title: "iReport report",
    type: "document",
    fields: [
      { name: "targetId", title: "Reported post ID", type: "string" },
      { name: "reporterId", title: "Reporter ID", type: "string", readOnly: true },
      { name: "reason", title: "Reason", type: "text", rows: 3 },
      { name: "createdAt", title: "Reported at", type: "datetime", readOnly: true },
    ],
  },
];
