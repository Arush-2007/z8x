# Internship finder

It tells students about new internships, and reminds them of applications that nobody has answered. One z8x workspace serves all students. They need no z8x account, only a Google one.

| File              | What it is                                                    |
| ----------------- | ------------------------------------------------------------- |
| `google-setup.js` | Makes the Google Sheet and the three forms. Google runs it    |
| `workflows.ts`    | The two workflows, made only of steps that every customer has |
| `code.ts`         | What the Code steps in them run                               |

- **Internship finder** runs every hour from 8 AM to 10 PM, about 465 runs a month. It reads the list of each company, finds the internships in India and sends each student one email with what is new for them.
- **Application check-up** runs on Monday at 9 AM. It reminds each student of applications without an answer for 7 to 35 days.

## Setting it up

1. **Make the sheet.** Open a new, empty Google Sheet with the Google account that should send the emails. Choose Extensions > Apps Script, delete what stands there, paste all of `google-setup.js`, save, choose `setUp` beside Run, and press Run. Google asks for permission. It warns that it has not verified the app, because the app is your own script: choose Advanced, and then go on.
2. **Make the addresses safe.** The tab Links holds the links to change the sign-up form and the report form. In each of the two, choose Settings > Responses > Collect email addresses > **Verified**. Without that, anybody can sign up or stop somebody else.
3. **Check who can answer.** Open the sign-up link in a private window. If Google does not let you answer after you sign in with another account, open the form, choose Share, and under General access choose Anyone with the link, as Responder.
4. **Fill in Companies**, one row each: the name, and the address of its list. "Failed tries" stays empty.
5. **Connect Google in z8x**, with the same account, at a Sheets step and at a Send Email step.
6. **Add the workflows** with `npm run finder:add`, or on the server `./manage.sh finder:add`. It asks for the workspace, the Google account, and the cell beside "Settings for z8x" in the tab Links.
7. **Choose the sheet once.** Open the step Companies of the Internship finder in z8x and choose the sheet. Google lets z8x open only what you have chosen.
8. **Try it with only yourself in Students.** A test sends real emails to everybody in that tab. Then publish both.

## The addresses of companies

| Service         | Address                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------- |
| Greenhouse      | `https://boards-api.greenhouse.io/v1/boards/<name>/jobs`                                     |
| Lever           | `https://api.lever.co/v0/postings/<name>?mode=json`                                          |
| Ashby           | `https://api.ashbyhq.com/posting-api/job-board/<name>`                                       |
| SmartRecruiters | `https://api.smartrecruiters.com/v1/companies/<name>/postings?country=in&limit=100&q=intern` |

These four publish their lists for everybody to read. Do not add sites that forbid it, such as LinkedIn, Internshala or Naukri. Leave out a company that asks for it. A list above 5 MB cannot be read. All lists of one run together may have 50 MB: the first 143 have 38 MB, so leave room and add at most about 20 more of the usual size.

## What a student gets

- **What counts as an internship.** A title with intern, trainee, apprentice or co-op, at a place in India, posted within a year. One that was posted more than 60 days ago comes with the advice to check that it is still open.
- **Links for a referral.** Each company comes with links that search LinkedIn for people from the student's college, people in that kind of work, and recruiters. The student opens them and writes to people. z8x never reads LinkedIn.
- **Never the same one twice.** The finder remembers what it has sent to whom.

## Everyday work

- **A company was left out.** You get one email after 45 failed tries, which is three days. Correct its address and empty its cell "Failed tries".
- **An internship that the finder does not see.** Add it with the third form in Links. Students get it once you write `yes` into the column Checked of the tab Posts.
- **Another role or city.** Add a row to the tab Choices and run `updateChoices` in Apps Script. An internship that no role fits goes to everybody, so describe each role with all its words.
- **A student wants to be forgotten.** Delete their rows in Students and Applications, and their answers in both forms.
- **Do not rename or delete columns.** The workflows find them by name.
- **Many students.** Gmail lets an ordinary account send to [500 people a day](https://support.google.com/mail/answer/22839).
