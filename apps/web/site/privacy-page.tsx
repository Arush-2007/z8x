import type { ReactNode } from "react";
import { owner, policyFrom } from "./owner";
import { Contact, SiteLink, SitePage, WIDTH } from "./site-page";

/**
 * What we save, why, and for how long. It must stay true: `privacy.test.ts` fails
 * when a time in the code is another one than here. After a change, tell the
 * customers, and change `policyFrom`.
 */
const SAVED: { what: string; text: string; until: string }[] = [
  {
    what: "Your account",
    text: "Name, email address, your settings, and your picture if you sign in with Google or GitHub. Of a password we keep only a scrambled form that cannot be turned back.",
    until: "Until your account is deleted.",
  },
  {
    what: "Where you are signed in",
    text: "Internet address and kind of browser. They keep your account safe, and you see them in your settings. We also count requests from an internet address, to stop abuse.",
    until: "A sign-in ends after 30 days, or when you sign out.",
  },
  {
    what: "Your workflows",
    text: "Their steps, settings and earlier versions, also of workflows that you have closed. If a workflow must not do the same thing twice, it remembers what it has seen, such as an email address.",
    until: "Until you delete the workflow, or your account is deleted.",
  },
  {
    what: "Connected accounts and keys",
    text: "The access that Google gives us, or a key that you paste, and the name of that account. They are saved encrypted.",
    until: "Until you delete them under Credentials.",
  },
  {
    what: "What passes through a workflow",
    text: "For example answers to a form, rows of a sheet, the text of an email, an AI’s answer. You see it on the page of the run, and a run can go on after a fault.",
    until:
      "Until the end of the month after the run ended. A run that still waits is kept until it has ended.",
  },
  {
    what: "Messages while a workflow is stopped",
    text: "What arrives in that time, so that you can still start it.",
    until: "For 30 days.",
  },
  {
    what: "The history on your dashboard",
    text: "Short lines about each run: when it ran, its name, how many items it had, errors, and details such as the address and subject of an email it sent or the address of a person who filled in your form.",
    until: "For one year after the run.",
  },
  {
    what: "Emails from us to you",
    text: "The address, the subject and when it was sent. We delete the text as soon as it is sent.",
    until: "For 60 days.",
  },
  {
    what: "Payments",
    text: "Plan, amount, date and the reference of the payment. We don’t see your card or bank login.",
    until: "For as long as tax law asks us to.",
  },
];

export function PrivacyPage() {
  return (
    <SitePage>
      <article
        className={`${WIDTH} py-11 leading-relaxed [&_li]:mb-2 [&_p]:mb-3.5 [&_ul]:mb-3.5 [&_ul]:list-disc [&_ul]:pl-5.5`}
      >
        <Text>
          <h1 className="mb-4 font-bold text-4xl tracking-tight md:text-5xl">
            Privacy policy
          </h1>
          <p>In force from {policyFrom}</p>
          <div className="rounded-lg border-2 border-[#1264d1] px-6 pt-5 pb-1">
            <ul>
              <li>
                We save what your workflows need to run, and delete most of it
                after one to two months.
              </li>
              <li>
                We use your Google data only for the steps that you build. We
                don’t sell it, show ads with it or train an AI on it.
              </li>
              <li>There are no ads and no trackers on this website.</li>
              <li>
                Write to <Contact /> to see, correct or delete your data.
              </li>
            </ul>
          </div>

          <Heading>Who we are</Heading>
          <p>
            Guideboard is run by {owner.name}, {owner.place}. This policy is
            about guideboard.in and app.guideboard.in. For every question about
            your data, write to <Contact />.
          </p>
          <Heading>What we save, and for how long</Heading>
        </Text>
        <dl className="mb-6 max-w-5xl border-t">
          {SAVED.map(({ what, text, until }) => (
            <div
              key={what}
              className="grid gap-x-8 gap-y-1.5 border-b py-4 md:grid-cols-[14rem_1.4fr_1fr]"
            >
              <dt className="font-semibold">{what}</dt>
              <dd>{text}</dd>
              <dd className="text-muted-foreground">{until}</dd>
            </div>
          ))}
        </dl>
        <Text>
          <p>
            Our backups are encrypted copies of all this. What we delete stays
            in older backups for up to 45 days more. We use those only to repair
            a loss, and if we ever do, we delete it again.
          </p>
          <p>
            We use only the cookies that signing in needs. Your browser also
            remembers small choices, such as which notices you have seen.
          </p>

          <Heading>Data from your Google account</Heading>
          <Part>Signing in</Part>
          <p>
            We get your name, email address and picture, to make your account
            and show who is signed in.
          </p>
          <Part>Google Sheets</Part>
          <p>
            We ask for the permission <code>drive.file</code>. It opens only the
            spreadsheets that you choose in Google’s own window. Workflows read,
            add, change, delete and format rows there and can add columns, as
            you set them up. We also read the email address of the account, to
            show you which one is connected.
          </p>
          <p>
            If a workflow starts when a sheet changes, we look at the sheet
            every few minutes. From that look we keep the names of its tabs and
            columns and a short fingerprint of each cell, but not the text of
            the cells. We save the rows that start a run or that a step reads or
            writes as part of that run, for the time given above.
          </p>
          <Part>Gmail</Part>
          <p>
            Only if you add a step that sends an email, we ask for the
            permission <code>gmail.send</code>. We send the emails that your
            workflow makes. With it, we cannot read your mailbox.
          </p>
          <Part>Google Forms</Part>
          <p>
            We ask for the same permission, <code>drive.file</code>. It opens
            only the forms that you choose in Google’s own window. We read their
            questions and answers, and change nothing in them.
          </p>
          <p>
            We look for new answers every few minutes. Between two looks we keep
            only the ids and times of recent answers, not what they say. We save
            the answers that start a run as part of that run, for the time given
            above.
          </p>
          <p>
            A form that you connected earlier with a small script still sends us
            each new answer by itself. For that we need no permission.
          </p>
          <Part>What we promise about it</Part>
          <p>
            Guideboard’s use and transfer of information received from Google
            APIs will adhere to the{" "}
            <SiteLink href="https://developers.google.com/terms/api-services-user-data-policy">
              Google API Services User Data Policy
            </SiteLink>
            , including the Limited Use requirements. This means:
          </p>
          <ul>
            <li>
              We use it only for the features that you see and use in
              Guideboard.
            </li>
            <li>
              We don’t sell it, and we don’t use it for ads or to judge
              anybody’s credit.
            </li>
            <li>We don’t use it to build, train or improve any AI model.</li>
            <li>
              We give it to others only when your workflow does so, when it is
              needed for security, or when the law requires it.
            </li>
            <li>
              No person reads it, unless you ask us to look at something, it is
              needed for security such as to stop abuse, or the law requires it.
            </li>
          </ul>
          <Part>Taking the access back</Part>
          <p>
            Delete the account under Credentials in Guideboard. This deletes the
            access that we saved. To also end the permission at Google, remove
            Guideboard at{" "}
            <SiteLink href="https://myaccount.google.com/connections">
              myaccount.google.com/connections
            </SiteLink>
            . What your runs have saved is deleted in the time given above, or
            earlier if you write to us.
          </p>

          <Heading>Who else gets data</Heading>
          <p>These companies work for us and may use the data only for that:</p>
          <ul>
            <li>
              <b>Google Cloud</b>, in Mumbai, India, runs our server, database
              and files.
            </li>
            <li>
              <b>Cloudflare</b> keeps our encrypted backups. It cannot read
              them. They may lie outside India.
            </li>
            <li>
              <b>Resend</b>, in the United States, delivers the emails that we
              send you, such as a link for a new password or news of a failed
              workflow.
            </li>
          </ul>
          <p>
            Others get data only because you decide so: the apps and web
            addresses that your workflow sends something to, and the people it
            emails. If you add an AI step, OpenAI, Anthropic or Google gets what
            you put into that step, through your own key. Their own terms then
            apply. This can include rows from Google Sheets, if you put them
            there.
          </p>
          <p>
            We also give data to an authority if Indian law requires it. We sell
            data to nobody.
          </p>

          <Heading>How we protect it</Heading>
          <ul>
            <li>
              Everything travels encrypted between you, us and the apps you
              connect.
            </li>
            <li>
              Accounts and keys that you connect are encrypted once more. The
              website itself cannot open them. Only the program that runs your
              workflows can.
            </li>
            <li>Every customer’s data is kept apart from the others’.</li>
            <li>
              If data ever gets into wrong hands, we tell those concerned and
              the authorities, as the law asks.
            </li>
          </ul>

          <Heading>Your rights</Heading>
          <p>
            You can ask us what we have saved about you, and have it corrected
            or deleted. You can also take back your consent, or name somebody
            who may do this for you if you no longer can. Write to <Contact />{" "}
            from the address of your account. We answer, and correct or delete
            what you ask, within 5 business days (Monday to Friday, without
            public holidays). Only the older backups take longer, as described
            above. You can download the runs of a month as an Excel file
            yourself, from the dashboard of a workflow.
          </p>
          <p>
            If you are not content with our answer, you can complain to the Data
            Protection Board of India.
          </p>

          <Heading>If your data is in somebody else’s workflow</Heading>
          <p>
            Perhaps you filled in a form, or got an email, from a business that
            uses Guideboard. That business decides what happens with your data,
            and we only carry it out. Please ask the business first. If you
            write to us, we pass it on.
          </p>
          <p>
            If you use Guideboard with data about your own customers, you are
            the one who must tell them and have a right to use it.
          </p>

          <Heading>Children</Heading>
          <p>Guideboard is for people aged 18 and over.</p>

          <Heading>Changes</Heading>
          <p>
            If we change this policy, we change the date at the top. If we want
            to use your data in a new way, we email you first and ask for your
            consent where the law or Google requires it.
          </p>
        </Text>
      </article>
    </SitePage>
  );
}

/** Lines that are easy to read, beside the wider table. */
const Text = ({ children }: { children: ReactNode }) => (
  <div className="max-w-3xl">{children}</div>
);

const Heading = ({ children }: { children: string }) => (
  <h2 className="mt-11 mb-3 font-bold text-2xl tracking-tight">{children}</h2>
);

const Part = ({ children }: { children: string }) => (
  <h3 className="mt-6 mb-1.5 font-semibold text-lg">{children}</h3>
);
