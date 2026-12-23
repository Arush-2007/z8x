/** What every Sheets node needs. It reaches only files that a person has chosen. */
export const connection = {
  app: "google",
  scopes: ["https://www.googleapis.com/auth/drive.file"],
};
