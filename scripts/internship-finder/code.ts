/**
 * What the Code steps of the internship finder run. Each text is one program: it
 * reads its values from `input`, always as text, and returns a list.
 */

/** Takes a text apart that a “Combine items” step made, with JSON in each line. */
const readLines = String.raw`
const readLines = (text) => text.split("\n").filter(Boolean).map((line) => JSON.parse(line));`;

/**
 * The students who want alerts. Whoever fills in the form again changes their
 * answer, so the last one counts. Google puts the address that it has checked in a
 * column of its own, with a name that depends on the language of the account.
 */
const readStudents = `
const addressIn = (row) => {
  const column = Object.keys(row).find((name) => /^e-?mail/i.test(name));
  return (row[column] || "").trim().toLowerCase();
};
const lastAnswers = new Map(readLines(input.students).map((row) => [addressIn(row), row]));
const students = [...lastAnswers]
  .filter(([email, row]) => email && row.Age && row.Consent && !/^stop/i.test(row.Alerts))
  .map(([email, row]) => ({
    email,
    name: (row.Name || "").trim(),
    college: (row.College || "").trim().replace(/\\s+/g, " ").slice(0, 80),
    row,
  }));`;

/** Such as “5 Jan 2027”. A day that the sheet does not hold is left as it is. */
const showDay = String.raw`
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const showDay = (day) => day.replace(/^(\d{4})-(\d\d)-(\d\d)$/, (_, year, month, date) => Number(date) + " " + MONTHS[month - 1] + " " + year);`;

/**
 * Finds the internships in India in the list of one company. The four hiring
 * services write their lists differently: Greenhouse, Lever, Ashby and
 * SmartRecruiters. Only the title counts, because some companies call every job an
 * internship in the other fields.
 */
export const INTERNSHIPS = String.raw`
let answer = null;
try { answer = JSON.parse(input.body); } catch {}
const list = Array.isArray(answer) ? answer : answer && (answer.jobs || answer.content);
if (!Array.isArray(list)) throw new Error("This is not a list of openings. Look at the address of " + input.company);

const INDIA = /\b(india|bengaluru|bangalore|mumbai|pune|hyderabad|chennai|delhi|gurgaon|gurugram|noida|kolkata|ahmedabad|jaipur|kochi|coimbatore|indore|chandigarh|mohali|secunderabad|thane|nashik|nagpur|gandhinagar|gift city|vadodara|surat|faridabad|ghaziabad|lucknow|bhopal|visakhapatnam|vizag|bhubaneswar|mysore|mysuru|mangalore|mangaluru|thiruvananthapuram|trivandrum|goa)\b/i;
const placeOf = ({ categories, location, secondaryLocations = [] }) => {
  if (categories) return (categories.allLocations || [categories.location]).join(" or ");
  if (typeof location === "string") return [location, ...secondaryLocations.map((other) => other.location)].join(" or ");
  if (!location) return "";
  return location.name || [location.city, location.country === "in" ? "India" : location.country].filter(Boolean).join(", ");
};
const linkOf = (job) => job.absolute_url || job.hostedUrl || job.jobUrl
  || (job.company ? "https://jobs.smartrecruiters.com/" + job.company.identifier + "/" + job.id : "");
const dayOf = (date) => date ? new Date(date).toISOString().slice(0, 10) : "";

const isInternship = (title) => /\bintern(ship)?s?\b/i.test(title)
  // Such as “Graduate Apprentice”, but not “Manager, Trainee Engagement”.
  || (/\b(trainee|apprentice(ship)?|co-op)s?\b/i.test(title) && !/\b(manager|head|lead|senior|sr|trainer)\b/i.test(title));

// Many companies leave one open for months. After a year it was only forgotten.
const oldest = dayOf(Date.now() - 365 * 24 * 60 * 60 * 1000);
return list.map((job) => ({
  title: (job.title || job.text || job.name || "").trim(),
  company: input.company,
  place: placeOf(job),
  posted: dayOf(job.first_published || job.createdAt || job.publishedAt || job.releasedDate),
  applyBy: dayOf(job.application_deadline),
  link: linkOf(job),
})).filter((job) => isInternship(job.title) && INDIA.test(job.place) && job.posted >= oldest);
`;

/**
 * Gives one text for each student and internship that fit each other: the address
 * of the student and the link. Everything else is given once, and there are at most
 * 60 for a student and 10,000 in all, the newest first. So 500 students who all join
 * in the same hour still stay below the largest result of a Code step. The tab “Choices” holds the words that stand
 * for each role and city of the form.
 */
export const MATCHES = String.raw`${readLines}${readStudents}
const today = new Date().toISOString().slice(0, 10);
const byHand = readLines(input.posts)
  .filter((post) => /^https?:\/\/\S+$/.test((post.Link || "").trim()))
  .map((post) => ({
    title: post.Title.trim(),
    company: post.Company.trim(),
    place: post.City.trim(),
    posted: post.Day,
    applyBy: post["Last day"] || "",
    link: post.Link.trim(),
  }));
const open = [...readLines(input.lists).flat(), ...byHand].filter(({ applyBy }) => !applyBy || applyBy >= today);
const jobs = [...new Map(open.map((job) => [job.link, job])).values()];

const split = (text) => (text || "").split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
const patternOf = (words) => new RegExp(
  // Whole words, so that “ai” is not found in “retail”. Without words, it fits everything.
  words.length === 0 ? "" : "(?<![\\p{L}\\p{N}])(?:" + words.map((word) => word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join("|") + ")(?![\\p{L}\\p{N}])", "iu");
const choices = readLines(input.choices).map((row) => {
  const words = split(row.Words);
  return { question: row.Question.trim(), name: row.Choice.trim().toLowerCase(), isAny: words.length === 0, pattern: patternOf(words) };
});
const patternsFor = (question, answer) => split(answer).map((name) =>
  (choices.find((choice) => choice.question === question && choice.name === name) || { pattern: patternOf([name]) }).pattern);
const wants = students.map(({ email, row }) => ({
  email, roles: patternsFor("Roles", row.Roles), cities: patternsFor("Cities", row.Cities),
}));
const allRoles = choices.filter(({ question, isAny }) => question === "Roles" && !isAny);

const known = jobs
  .sort((a, b) => b.posted.localeCompare(a.posted))
  .map((job) => ({
    ...job,
    text: job.place + " " + job.title,
    // Such as “Summer Intern 2027”, which may be for anybody.
    isForAllRoles: !allRoles.some(({ pattern }) => pattern.test(job.title)),
    isAnywhere: /^(remote|india|or|[\s,|()-])*$/i.test(job.place),
  }));
const most = Math.min(60, Math.floor(10000 / wants.length));
const matches = wants.flatMap(({ email, roles, cities }) => known
  .filter(({ title, text, isForAllRoles, isAnywhere }) =>
    (isForAllRoles || roles.some((role) => role.test(title))) &&
    (isAnywhere || cities.some((city) => city.test(text))))
  .slice(0, most)
  .map(({ link }) => email + " " + link));
return { matches, jobs, students: Object.fromEntries(students.map(({ email, name, college }) => [email, { name, college }])) };
`;

/**
 * Makes one email for each student, with the newest internships first. Under the
 * first one of each company stand links that search LinkedIn for people who could
 * refer the student. The student opens them, and nothing here reads LinkedIn.
 */
export const EMAILS = String.raw`${showDay}
const search = (...words) => "https://www.linkedin.com/search/results/people/?keywords="
  + encodeURIComponent(words.join(" ")).replace(/['()*!]/g, (sign) => "%" + sign.charCodeAt(0).toString(16));
const withoutBrackets = (text) => text.replace(/\([^)]*\)|\[[^\]]*\]/g, " ");
// “Software Engineer (CPD) - Winter Intern” is the work of a “Software Engineer”.
const workIn = (title) => withoutBrackets(title)
  .replace(/\b(intern(ship)?s?|trainees?|apprentice(ship)?s?|co-op|freshers?|or|roles?|summer|winter|spring|autumn|fall|20\d\d)\b/gi, " ")
  .split(/\s[-–—]+(?=\s|$)|[–—|,:]+/).map((part) => part.trim().replace(/\s+/g, " ").replace(/[\s-]+$/, "")).find((part) => /\p{L}/u.test(part));
const referrals = (job, college) => {
  const company = withoutBrackets(job.company).trim().replace(/\s+/g, " ");
  const work = workIn(job.title);
  return [
    "   Who could refer you there, on LinkedIn:",
    ...(college ? ["   - From your college: " + search(company, college)] : []),
    ...(work ? ["   - In this kind of work: " + search(company, work)] : []),
    "   - Recruiters: " + search(company, "recruiter"),
  ];
};

const longAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const byLink = new Map(JSON.parse(input.jobs).map((job) => [job.link, job]));
const students = JSON.parse(input.students);
const byStudent = Map.groupBy(input.matches.split("\n").map((match) => match.split(" ")), ([email]) => email);
return [...byStudent].map(([email, matches]) => {
  const { name, college } = students[email];
  const jobs = matches.map(([, link]) => byLink.get(link)).sort((a, b) => b.posted.localeCompare(a.posted));
  const [first] = jobs;
  return {
    email,
    name,
    subject: jobs.length === 1 ? "New internship: " + first.title + " at " + first.company : jobs.length + " new internships for you",
    text: jobs.map((job, index) => [
      index + 1 + ". " + job.title,
      "   " + [job.company, job.place].filter(Boolean).join(", "),
      "   Posted " + showDay(job.posted)
        + (job.applyBy ? ". Apply by " + showDay(job.applyBy) : job.posted < longAgo ? ". That is long ago, so check that it is still open" : ""),
      "   " + job.link,
      ...(jobs.findIndex(({ company }) => company === job.company) === index ? referrals(job, college) : []),
    ].join("\n")).join("\n\n"),
  };
});
`;

/**
 * Makes one email for each student with applications that have had no answer for 7
 * to 35 days. A student who reports the same application again changes it, so the
 * last report counts.
 */
export const CHECK_UP = String.raw`${readLines}${readStudents}${showDay}
const plain = (text) => (text || "").trim().replace(/\s+/g, " ");
const last = new Map(readLines(input.applications).map((row) => {
  if (row.Day === undefined) throw new Error("The tab Applications has no column Day");
  const report = { email: addressIn(row), company: plain(row.Company), role: plain(row.Role), status: plain(row.Status), day: row.Day };
  return [JSON.stringify([report.email, report.company.toLowerCase(), report.role.toLowerCase()]), report];
}));
const today = Date.parse(new Date().toISOString().slice(0, 10));
const daysSince = (day) => Math.round((today - Date.parse(day)) / (24 * 60 * 60 * 1000));
const waiting = [...last.values()]
  .map((report) => ({ ...report, days: daysSince(report.day) }))
  .filter(({ status, days }) => status === "Applied" && days >= 7 && days <= 35)
  .sort((a, b) => b.days - a.days);
return students.flatMap(({ email, name }) => {
  const own = waiting.filter((report) => report.email === email);
  if (own.length === 0) return [];
  return [{
    email,
    name,
    subject: own.length === 1 ? "No answer yet from " + own[0].company : "No answer yet from " + own.length + " companies",
    text: own.map(({ company, role, day, days }, index) =>
      index + 1 + ". " + company + ", " + role + "\n   Applied " + showDay(day) + ", " + days + " days ago").join("\n\n"),
  }];
});
`;
