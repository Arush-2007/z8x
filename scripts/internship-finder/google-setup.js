/**
 * Makes the tabs and the three forms of the internship finder, in a Google Sheet.
 * Google runs it, not z8x: open a new, empty sheet, choose Extensions and then
 * Apps Script, paste this file there, and run `setUp`.
 *
 * Afterwards, two things are left that a script cannot do. In the sign-up form and
 * the report form, choose Settings, Responses, “Collect email addresses” and then
 * “Verified”. Without that, anybody can sign up or stop somebody else.
 */

/**
 * The words that stand for each role and city. They are looked for as whole words
 * in the title and the place of an internship. A choice without words fits
 * everything. An internship that no role fits is sent to everybody.
 */
const CHOICES = [
  [
    "Roles",
    "Software",
    "software, developer, sde, backend, back-end, back end, frontend, front-end, front end, full stack, full-stack, fullstack, web, mobile, android, ios, devops, cloud, infrastructure, qa, quality assurance, security, systems engineer, it intern, it support, tech support",
  ],
  [
    "Roles",
    "Data and AI",
    "data, analyst, analytics, machine learning, ml, ai, genai, llm, nlp, deep learning, computer vision, research scientist, research engineer, research engineering",
  ],
  [
    "Roles",
    "Electronics and hardware",
    "hardware, electronics, electrical, embedded, firmware, vlsi, asic, fpga, rtl, silicon, semiconductor, robotics",
  ],
  [
    "Roles",
    "Mechanical and civil",
    "mechanical, civil, manufacturing, automotive, structural, cad, production, sustaining engineer",
  ],
  [
    "Roles",
    "Product and design",
    "product, design, designer, ux, ui, graphic, project management, program management",
  ],
  [
    "Roles",
    "Marketing and sales",
    "marketing, sales, sdr, business development, growth, brand, content, social media, communications, crm, seo, partnerships, partner programs, customer success",
  ],
  [
    "Roles",
    "Finance",
    "finance, financial, accounting, accounts, tax, audit, risk, treasury, investment, equity, banking",
  ],
  [
    "Roles",
    "Human resources",
    "hr, human resources, talent, trainer, interview, recruitment, recruiter, recruiting, people, learning and development, learning & development",
  ],
  [
    "Roles",
    "Law and policy",
    "legal, law, policy, compliance, government affairs, privacy",
  ],
  [
    "Roles",
    "Operations and strategy",
    "operations, supply, supply chain, logistics, procurement, sourcing, inventory, strategy, consulting, consultant, business, founder's office, founder’s office, founders office, sustainability, data entry, project management",
  ],
  ["Roles", "Any role", ""],
  ["Cities", "Bengaluru", "bengaluru, bangalore"],
  ["Cities", "Hyderabad", "hyderabad"],
  ["Cities", "Pune", "pune"],
  ["Cities", "Mumbai", "mumbai, navi mumbai, thane"],
  [
    "Cities",
    "Delhi NCR",
    "delhi, new delhi, gurgaon, gurugram, noida, ghaziabad, faridabad",
  ],
  ["Cities", "Chennai", "chennai"],
  ["Cities", "Kolkata", "kolkata"],
  ["Cities", "Ahmedabad", "ahmedabad, gandhinagar"],
  ["Cities", "Remote", "remote"],
  ["Cities", "Any city", ""],
];

/** Run this once, in a new and empty sheet. */
// biome-ignore lint/correctness/noUnusedVariables: A person runs it, in Google.
function setUp() {
  const file = SpreadsheetApp.getActiveSpreadsheet();
  const [first, ...others] = file.getSheets();
  if (others.length > 0 || first.getLastRow() > 0) {
    throw new Error(
      "This sheet is not empty, so nothing was changed. Make a new sheet and run this there.",
    );
  }
  file.setSpreadsheetLocale("en_IN");
  file.setSpreadsheetTimeZone("Asia/Kolkata");
  first.setName("Companies");
  fill_(first, [["Company", "Address", "Failed tries"]]);
  const choices = file.insertSheet("Choices");
  fill_(choices, [["Question", "Choice", "Words"], ...CHOICES]);

  const signUp = addSignUpForm_(file);
  const report = addReportForm_(file);
  const posts = addPostForm_(file);
  updateChoices();

  const settings = {
    spreadsheetId: file.getId(),
    tabs: Object.fromEntries(
      file.getSheets().map((tab) => [tab.getName(), String(tab.getSheetId())]),
    ),
    ownerEmail: Session.getEffectiveUser().getEmail(),
    forms: {
      signUp: signUp.getPublishedUrl(),
      report: report.getPublishedUrl(),
    },
  };
  fill_(file.insertSheet("Links"), [
    ["What", "Link"],
    ["Sign-up form, for students", settings.forms.signUp],
    ["Report form, for students", settings.forms.report],
    ["Form to add an internship by hand", posts.getPublishedUrl()],
    ["Change the sign-up form", signUp.getEditUrl()],
    ["Change the report form", report.getEditUrl()],
    ["Settings for z8x", JSON.stringify(settings)],
  ]);
}

/** Run this after changing the tab “Choices”, so the sign-up form offers the same. */
function updateChoices() {
  const file = SpreadsheetApp.getActiveSpreadsheet();
  const [, ...rows] = file
    .getSheetByName("Choices")
    .getDataRange()
    .getDisplayValues();
  const wrong = rows.find(([, choice]) => choice.includes(","));
  if (wrong) {
    throw new Error(
      `Take the comma out of the choice “${wrong[1]}”. Google puts commas between the answers of a student.`,
    );
  }
  const form = FormApp.openByUrl(file.getSheetByName("Students").getFormUrl());
  for (const item of form.getItems(FormApp.ItemType.CHECKBOX)) {
    const names = rows
      .filter(([question]) => question === item.getTitle())
      .map(([, choice]) => choice);
    if (names.length > 0) item.asCheckboxItem().setChoiceValues(names);
  }
}

function addSignUpForm_(file) {
  const form = FormApp.create("Internship alerts")
    .setDescription(
      "Get an email when a company posts an internship that fits you. Fill this in again to change your answers or to stop the emails. Your last answer counts.",
    )
    .setCollectEmail(true)
    .setConfirmationMessage(
      "Saved. You get an email as soon as something new fits. If nothing arrives, look in your spam folder.",
    );
  const alerts = form.addMultipleChoiceItem().setTitle("Alerts");
  const details = form.addPageBreakItem().setTitle("What are you looking for?");
  // Whoever stops needs to answer nothing else.
  alerts
    .setChoices([
      alerts.createChoice("Send me internships", details),
      alerts.createChoice("Stop all emails", FormApp.PageNavigationType.SUBMIT),
    ])
    .setRequired(true);
  form.addTextItem().setTitle("Name").setRequired(true);
  // The tab “Choices” gives what they offer.
  form.addCheckboxItem().setTitle("Roles").setRequired(true);
  form.addCheckboxItem().setTitle("Cities").setRequired(true);
  form
    .addMultipleChoiceItem()
    .setTitle("Age")
    .setChoiceValues(["I am 18 or older"])
    .setRequired(true);
  form
    .addCheckboxItem()
    .setTitle("Consent")
    .setHelpText(
      "Your answers are used only to send you internships and reminders about your applications. They are kept in a private Google Sheet. To have them deleted, reply to any of the emails.",
    )
    .setChoiceValues(["I agree"])
    .setRequired(true);
  connect_(form, file, "Students");
  return form;
}

function addReportForm_(file) {
  const form = FormApp.create("Tell us about an application")
    .setDescription(
      "Tell us when you applied, and we remind you if no answer comes. Send it again with the same company and role when something changes.",
    )
    .setCollectEmail(true)
    .setConfirmationMessage("Saved. Good luck!");
  form.addTextItem().setTitle("Company").setRequired(true);
  form.addTextItem().setTitle("Role").setRequired(true);
  form
    .addMultipleChoiceItem()
    .setTitle("Status")
    .setChoiceValues(["Applied", "Interview", "Offer", "Rejected", "Withdrawn"])
    .setRequired(true);
  const tab = connect_(form, file, "Applications");
  addDay_(tab, "Day", 1);
  return form;
}

function addPostForm_(file) {
  const form = FormApp.create("Add an internship").setDescription(
    "For internships that the finder does not see by itself. A person checks each one before students get it.",
  );
  form.addTextItem().setTitle("Title").setRequired(true);
  form.addTextItem().setTitle("Company").setRequired(true);
  form
    .addTextItem()
    .setTitle("City")
    .setHelpText("Or Remote")
    .setRequired(true);
  form
    .addTextItem()
    .setTitle("Link")
    .setHelpText("The page where a student applies")
    .setValidation(FormApp.createTextValidation().requireTextIsUrl().build())
    .setRequired(true);
  form.addDateItem().setTitle("Apply by");
  const tab = connect_(form, file, "Posts");
  addDay_(tab, "Day", 1);
  addDay_(tab, "Last day", titles_(tab).indexOf("Apply by") + 1);
  // A person writes “yes” here. Until then no student gets it.
  const checked = tab.getLastColumn() + 1;
  tab.insertColumnAfter(checked - 1);
  tab.getRange(1, checked).setValue("Checked");
  return form;
}

/** Publishes the form, and lets its answers arrive in a tab with this name. */
function connect_(form, file, name) {
  form.setPublished(true);
  const before = new Set(file.getSheets().map((tab) => tab.getSheetId()));
  form.setDestination(FormApp.DestinationType.SPREADSHEET, file.getId());
  // Google makes the tab, which can take a moment to be seen here.
  for (let look = 0; look < 20; look++) {
    SpreadsheetApp.flush();
    const added = SpreadsheetApp.openById(file.getId())
      .getSheets()
      .find((tab) => !before.has(tab.getSheetId()));
    if (added) return added.setName(name);
    Utilities.sleep(1000);
  }
  throw new Error(
    `Google did not make the tab ${name}. Delete this sheet, and begin again with a new one.`,
  );
}

/**
 * Adds a column that holds the day of another one as 2027-01-31. Google writes
 * dates in the style of the sheet's country, which z8x refuses to guess. The
 * formula stands in the first row and covers whole columns, because each new
 * answer inserts a row, which would shift any other range.
 */
function addDay_(tab, title, column) {
  const last = tab.getLastColumn();
  const letter = String.fromCharCode(64 + column);
  const from = `${letter}:${letter}`;
  tab.insertColumnAfter(last);
  tab
    .getRange(1, last + 1)
    .setFormula(
      `=ARRAYFORMULA(IF(ROW(${from})=1,"${title}",IF(${from}="","",TEXT(${from},"yyyy-mm-dd"))))`,
    );
}

const titles_ = (tab) =>
  tab.getRange(1, 1, 1, tab.getLastColumn()).getDisplayValues()[0];

function fill_(tab, rows) {
  tab.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  tab.setFrozenRows(1);
}
