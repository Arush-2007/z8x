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
    "software, developer, sde, backend, back-end, back end, frontend, front-end, front end, full stack, full-stack, fullstack, web, mobile, android, ios, devops, cloud, infrastructure, qa, quality assurance, security, threat, systems engineer, it intern, it support, tech support",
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
    "mechanical, civil, manufacturing, automotive, homologation, structural, cad, production, sustaining engineer",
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
    "finance, financial, accounting, accounts, tax, audit, risk, treasury, investment, equity, banking, ca industrial, industrial trainee",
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
  ["Cities", "Hyderabad", "hyderabad, secunderabad, bachupalle"],
  ["Cities", "Pune", "pune"],
  ["Cities", "Mumbai", "mumbai, navi mumbai, thane"],
  [
    "Cities",
    "Delhi NCR",
    "delhi, new delhi, gurgaon, gurugram, noida, ghaziabad, faridabad",
  ],
  ["Cities", "Chennai", "chennai"],
  ["Cities", "Kolkata", "kolkata"],
  ["Cities", "Ahmedabad", "ahmedabad, gandhinagar, gift city"],
  ["Cities", "Remote", "remote"],
  ["Cities", "Any city", ""],
];

/**
 * Each company, and the public list of its openings. All were read on 24 December
 * 2026 and had openings in India then. Later changes are made in the sheet.
 */
const COMPANIES = [
  ["100ms", "https://api.lever.co/v0/postings/100ms?mode=json"],
  [
    "AbbVie",
    "https://api.smartrecruiters.com/v1/companies/AbbVie/postings?country=in&limit=100&q=intern",
  ],
  ["Abnormal.ai", "https://api.ashbyhq.com/posting-api/job-board/abnormal.ai"],
  ["Acceldata", "https://api.lever.co/v0/postings/acceldata?mode=json"],
  [
    "Acron Aviation",
    "https://api.lever.co/v0/postings/acronaviation?mode=json",
  ],
  ["Agoda", "https://boards-api.greenhouse.io/v1/boards/agoda/jobs"],
  ["AiPrise", "https://api.ashbyhq.com/posting-api/job-board/aiprise"],
  ["Airbnb", "https://boards-api.greenhouse.io/v1/boards/airbnb/jobs"],
  [
    "AlphaGrep Securities",
    "https://boards-api.greenhouse.io/v1/boards/alphagrepsecurities/jobs",
  ],
  ["Anthropic", "https://boards-api.greenhouse.io/v1/boards/anthropic/jobs"],
  [
    "Applus IDIADA",
    "https://api.smartrecruiters.com/v1/companies/ApplusIDIADA1/postings?country=in&limit=100&q=intern",
  ],
  ["Arcesium", "https://boards-api.greenhouse.io/v1/boards/arcesiumllc/jobs"],
  [
    "Arista Networks",
    "https://api.smartrecruiters.com/v1/companies/AristaNetworks/postings?country=in&limit=100&q=intern",
  ],
  ["Atlan", "https://api.ashbyhq.com/posting-api/job-board/atlan"],
  ["Atlys", "https://api.ashbyhq.com/posting-api/job-board/atlys"],
  [
    "Bosch",
    "https://api.smartrecruiters.com/v1/companies/BoschGroup/postings?country=in&limit=100&q=intern",
  ],
  ["C3 AI", "https://boards-api.greenhouse.io/v1/boards/c3iot/jobs"],
  ["Celonis", "https://boards-api.greenhouse.io/v1/boards/celonis/jobs"],
  [
    "Cerebras Systems",
    "https://api.ashbyhq.com/posting-api/job-board/cerebras",
  ],
  ["CertifyOS", "https://api.ashbyhq.com/posting-api/job-board/certifyos"],
  ["ClickHouse", "https://api.ashbyhq.com/posting-api/job-board/clickhouse"],
  ["CloudSEK", "https://boards-api.greenhouse.io/v1/boards/cloudsek/jobs"],
  ["Coinbase", "https://boards-api.greenhouse.io/v1/boards/coinbase/jobs"],
  ["Commure", "https://api.ashbyhq.com/posting-api/job-board/Commure"],
  ["Commvault", "https://boards-api.greenhouse.io/v1/boards/commvault/jobs"],
  [
    "Continental",
    "https://api.smartrecruiters.com/v1/companies/Continental/postings?country=in&limit=100&q=intern",
  ],
  ["Coupang", "https://boards-api.greenhouse.io/v1/boards/coupang/jobs"],
  ["CRED", "https://api.lever.co/v0/postings/cred?mode=json"],
  ["CynLr", "https://api.ashbyhq.com/posting-api/job-board/cynlr"],
  ["Databricks", "https://boards-api.greenhouse.io/v1/boards/databricks/jobs"],
  ["Datadog", "https://boards-api.greenhouse.io/v1/boards/datadog/jobs"],
  ["DoorDash", "https://boards-api.greenhouse.io/v1/boards/doordashindia/jobs"],
  [
    "Dr Reddy's Laboratories",
    "https://api.smartrecruiters.com/v1/companies/DrReddysLaboratoriesLimited/postings?country=in&limit=100&q=intern",
  ],
  ["Drivetrain", "https://api.lever.co/v0/postings/drivetrain?mode=json"],
  ["Druva", "https://boards-api.greenhouse.io/v1/boards/druva/jobs"],
  ["Duolingo", "https://boards-api.greenhouse.io/v1/boards/duolingo/jobs"],
  ["Elastic", "https://boards-api.greenhouse.io/v1/boards/elastic/jobs"],
  ["ElevenLabs", "https://api.ashbyhq.com/posting-api/job-board/elevenlabs"],
  [
    "Emergent",
    "https://boards-api.greenhouse.io/v1/boards/emergentlabsinc/jobs",
  ],
  [
    "Endava",
    "https://api.smartrecruiters.com/v1/companies/Endava/postings?country=in&limit=100&q=intern",
  ],
  ["Enterpret", "https://boards-api.greenhouse.io/v1/boards/enterpret/jobs"],
  ["Eudia", "https://boards-api.greenhouse.io/v1/boards/eudia/jobs"],
  [
    "Eurofins",
    "https://api.smartrecruiters.com/v1/companies/Eurofins/postings?country=in&limit=100&q=intern",
  ],
  [
    "Everpure (Pure Storage)",
    "https://boards-api.greenhouse.io/v1/boards/purestorage/jobs",
  ],
  [
    "Experian",
    "https://api.smartrecruiters.com/v1/companies/Experian/postings?country=in&limit=100&q=intern",
  ],
  ["FamPay", "https://api.lever.co/v0/postings/fampay?mode=json"],
  ["Fastly", "https://boards-api.greenhouse.io/v1/boards/fastly/jobs"],
  ["Figma", "https://boards-api.greenhouse.io/v1/boards/figma/jobs"],
  ["Fivetran", "https://boards-api.greenhouse.io/v1/boards/fivetran/jobs"],
  ["FourKites", "https://boards-api.greenhouse.io/v1/boards/fourkites/jobs"],
  [
    "Freshworks",
    "https://api.smartrecruiters.com/v1/companies/Freshworks/postings?country=in&limit=100&q=intern",
  ],
  ["GitLab", "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs"],
  ["Glance", "https://boards-api.greenhouse.io/v1/boards/glance/jobs"],
  ["Glean", "https://boards-api.greenhouse.io/v1/boards/gleanwork/jobs"],
  [
    "Grab",
    "https://api.smartrecruiters.com/v1/companies/Grab/postings?country=in&limit=100&q=intern",
  ],
  ["Graphcore", "https://boards-api.greenhouse.io/v1/boards/graphcore/jobs"],
  [
    "Graviton Research Capital",
    "https://boards-api.greenhouse.io/v1/boards/gravitonresearchcapital/jobs",
  ],
  ["Groww", "https://boards-api.greenhouse.io/v1/boards/groww/jobs"],
  ["HackerRank", "https://boards-api.greenhouse.io/v1/boards/hackerrank/jobs"],
  ["Harness", "https://boards-api.greenhouse.io/v1/boards/harnessinc/jobs"],
  ["Hevo Data", "https://api.lever.co/v0/postings/hevodata?mode=json"],
  ["HighRadius", "https://boards-api.greenhouse.io/v1/boards/highradius/jobs"],
  [
    "Hudson River Trading",
    "https://boards-api.greenhouse.io/v1/boards/wehrtyou/jobs",
  ],
  ["IMC", "https://boards-api.greenhouse.io/v1/boards/imc/jobs"],
  ["InMobi", "https://boards-api.greenhouse.io/v1/boards/inmobi/jobs"],
  ["Instawork", "https://boards-api.greenhouse.io/v1/boards/instawork/jobs"],
  [
    "Interview Kickstart",
    "https://api.ashbyhq.com/posting-api/job-board/interview-kickstart",
  ],
  [
    "Intuitive Surgical",
    "https://api.smartrecruiters.com/v1/companies/Intuitive/postings?country=in&limit=100&q=intern",
  ],
  [
    "Jump Trading",
    "https://boards-api.greenhouse.io/v1/boards/jumptrading/jobs",
  ],
  ["JumpCloud", "https://api.lever.co/v0/postings/jumpcloud?mode=json"],
  ["kAIgentic", "https://api.ashbyhq.com/posting-api/job-board/kaigentic"],
  ["Kantiv", "https://api.ashbyhq.com/posting-api/job-board/kantiv"],
  ["Karya", "https://boards-api.greenhouse.io/v1/boards/karya/jobs"],
  ["Lyzr", "https://api.ashbyhq.com/posting-api/job-board/lyzr"],
  ["Meesho", "https://api.lever.co/v0/postings/meesho?mode=json"],
  [
    "Merkle Science",
    "https://api.lever.co/v0/postings/merklescience?mode=json",
  ],
  ["Mindtickle", "https://api.lever.co/v0/postings/mindtickle?mode=json"],
  ["Mixpanel", "https://boards-api.greenhouse.io/v1/boards/mixpanel/jobs"],
  ["MongoDB", "https://boards-api.greenhouse.io/v1/boards/mongodb/jobs"],
  [
    "Nagarro",
    "https://api.smartrecruiters.com/v1/companies/nagarro1/postings?country=in&limit=100&q=intern",
  ],
  [
    "NEC Software Solutions",
    "https://api.smartrecruiters.com/v1/companies/NECSWS/postings?country=in&limit=100&q=intern",
  ],
  ["Netradyne", "https://boards-api.greenhouse.io/v1/boards/netradyne/jobs"],
  ["Netskope", "https://boards-api.greenhouse.io/v1/boards/netskope/jobs"],
  ["New Relic", "https://boards-api.greenhouse.io/v1/boards/newrelic/jobs"],
  [
    "NielsenIQ",
    "https://api.smartrecruiters.com/v1/companies/NielsenIQ/postings?country=in&limit=100&q=intern",
  ],
  ["Nium", "https://api.lever.co/v0/postings/nium?mode=json"],
  ["Observe.AI", "https://boards-api.greenhouse.io/v1/boards/observeai/jobs"],
  ["Okta", "https://boards-api.greenhouse.io/v1/boards/okta/jobs"],
  ["Optiver", "https://boards-api.greenhouse.io/v1/boards/optiverus/jobs"],
  ["Outreach", "https://api.lever.co/v0/postings/outreach?mode=json"],
  ["Payoneer", "https://boards-api.greenhouse.io/v1/boards/payoneer/jobs"],
  ["Paytm", "https://api.lever.co/v0/postings/paytm?mode=json"],
  [
    "PhonePe",
    "https://api.smartrecruiters.com/v1/companies/PHONEPELIMITED/postings?country=in&limit=100&q=intern",
  ],
  ["Plane", "https://api.ashbyhq.com/posting-api/job-board/plane"],
  ["Pocket FM", "https://api.lever.co/v0/postings/pocketfm?mode=json"],
  ["project44", "https://boards-api.greenhouse.io/v1/boards/project44/jobs"],
  ["PubMatic", "https://boards-api.greenhouse.io/v1/boards/pubmatic/jobs"],
  [
    "QAD",
    "https://api.smartrecruiters.com/v1/companies/QADInc/postings?country=in&limit=100&q=intern",
  ],
  [
    "Ramboll",
    "https://api.smartrecruiters.com/v1/companies/Ramboll3/postings?country=in&limit=100&q=intern",
  ],
  [
    "Razorpay",
    "https://boards-api.greenhouse.io/v1/boards/razorpaysoftwareprivatelimited/jobs",
  ],
  ["Redis", "https://api.ashbyhq.com/posting-api/job-board/redis"],
  ["Roblox", "https://boards-api.greenhouse.io/v1/boards/roblox/jobs"],
  ["Roku", "https://boards-api.greenhouse.io/v1/boards/roku/jobs"],
  ["Rubrik", "https://boards-api.greenhouse.io/v1/boards/rubrik/jobs"],
  ["Samsara", "https://boards-api.greenhouse.io/v1/boards/Samsara/jobs"],
  ["Sarvam AI", "https://api.ashbyhq.com/posting-api/job-board/sarvam"],
  [
    "SentinelOne",
    "https://boards-api.greenhouse.io/v1/boards/sentinellabs/jobs",
  ],
  [
    "ServiceTitan",
    "https://api.ashbyhq.com/posting-api/job-board/servicetitan",
  ],
  ["Sigmoid", "https://boards-api.greenhouse.io/v1/boards/sigmoid/jobs"],
  [
    "SingleStore",
    "https://boards-api.greenhouse.io/v1/boards/singlestore/jobs",
  ],
  ["Skyflow", "https://api.ashbyhq.com/posting-api/job-board/skyflow"],
  ["Smallest.ai", "https://api.ashbyhq.com/posting-api/job-board/smallest"],
  ["Smarsh", "https://api.lever.co/v0/postings/smarsh?mode=json"],
  ["SPAN", "https://api.ashbyhq.com/posting-api/job-board/span"],
  ["Stable Money", "https://api.lever.co/v0/postings/stable-money1?mode=json"],
  ["Stripe", "https://boards-api.greenhouse.io/v1/boards/stripe/jobs"],
  ["Sumo Logic", "https://boards-api.greenhouse.io/v1/boards/sumologic/jobs"],
  ["Supa Health", "https://api.ashbyhq.com/posting-api/job-board/supa"],
  [
    "Sutherland",
    "https://api.smartrecruiters.com/v1/companies/Sutherland/postings?country=in&limit=100&q=intern",
  ],
  [
    "Swiggy",
    "https://api.smartrecruiters.com/v1/companies/Swiggy/postings?country=in&limit=100&q=intern",
  ],
  ["Tala", "https://api.lever.co/v0/postings/tala?mode=json"],
  ["Tekion", "https://api.ashbyhq.com/posting-api/job-board/tekion"],
  ["Temporal", "https://api.ashbyhq.com/posting-api/job-board/temporal"],
  [
    "Tenstorrent",
    "https://boards-api.greenhouse.io/v1/boards/tenstorrent/jobs",
  ],
  [
    "Thoughtworks",
    "https://api.ashbyhq.com/posting-api/job-board/thoughtworks",
  ],
  ["Tide", "https://boards-api.greenhouse.io/v1/boards/tide/jobs"],
  ["Toast", "https://boards-api.greenhouse.io/v1/boards/toast/jobs"],
  [
    "Tower Research Capital",
    "https://boards-api.greenhouse.io/v1/boards/towerresearchcapital/jobs",
  ],
  ["Turing", "https://boards-api.greenhouse.io/v1/boards/turing/jobs"],
  ["Twilio", "https://boards-api.greenhouse.io/v1/boards/twilio/jobs"],
  [
    "Ubisoft",
    "https://api.smartrecruiters.com/v1/companies/Ubisoft2/postings?country=in&limit=100&q=intern",
  ],
  [
    "Wabtec",
    "https://api.smartrecruiters.com/v1/companies/Wabtec/postings?country=in&limit=100&q=intern",
  ],
  [
    "Wayground (Quizizz)",
    "https://api.lever.co/v0/postings/Wayground?mode=json",
  ],
  ["Waymo", "https://boards-api.greenhouse.io/v1/boards/Waymo/jobs"],
  ["Weekday", "https://api.lever.co/v0/postings/weekdayworks?mode=json"],
  [
    "Western Digital",
    "https://api.smartrecruiters.com/v1/companies/WesternDigital/postings?country=in&limit=100&q=intern",
  ],
  ["WorldQuant", "https://boards-api.greenhouse.io/v1/boards/worldquant/jobs"],
  ["YugabyteDB", "https://boards-api.greenhouse.io/v1/boards/yugabyte/jobs"],
  ["Zenoti", "https://boards-api.greenhouse.io/v1/boards/zenoti/jobs"],
  ["Zeta", "https://api.lever.co/v0/postings/zeta?mode=json"],
  ["Zinnov", "https://boards-api.greenhouse.io/v1/boards/zinnov/jobs"],
  ["Zscaler", "https://boards-api.greenhouse.io/v1/boards/zscaler/jobs"],
  ["Zuora", "https://boards-api.greenhouse.io/v1/boards/zuora/jobs"],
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
  fill_(first, [
    ["Company", "Address", "Failed tries"],
    ...COMPANIES.map((company) => [...company, ""]),
  ]);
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
  form
    .addTextItem()
    .setTitle("College")
    .setHelpText(
      "Its usual name, such as IIT Delhi. The emails then have links that find people from your college at each company, who could refer you.",
    );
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
      "Your answers are used only to send you internships, links to people who could refer you, and reminders about your applications. They are kept in a private Google Sheet. To have them deleted, reply to any of the emails.",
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
