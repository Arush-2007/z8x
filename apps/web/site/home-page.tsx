import { ClockIcon, UserCheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Logo } from "../components/logo";
import { cn } from "../lib/utils";
import { Contact, SignIn, SiteLink, SitePage, WIDTH } from "./site-page";

const GOOGLE_DATA = "google-data";
const ICON = 26;
/** Each in a square of the same size. The one of OpenAI is black, also on a dark page. */
const logo = (name: string) => (
  <span
    key={name}
    className={cn(
      "block size-6.5 [&>img]:size-full [&>img]:object-contain",
      name === "openai" && "dark:invert",
    )}
  >
    <Logo src={`/logos/${name}.svg`} size={ICON} />
  </span>
);

/** An invented job, as its run would show it. */
const EXAMPLE = [
  {
    icon: logo("googleform"),
    name: "Google Form",
    does: "A new job is entered",
    gave: "Hatchback, service, ₹4,200",
  },
  {
    icon: logo("google-sheets"),
    name: "Add Row",
    does: "It goes into the job list",
    gave: "Row 48 added to All jobs",
  },
  {
    icon: <ClockIcon size={ICON} />,
    name: "Wait",
    does: "Until the payment is due",
    gave: "Until 12 January, 9:00",
  },
  {
    icon: logo("google-sheets"),
    name: "Find Rows",
    does: "Looks for the job if it is still unpaid",
    gave: "Found, not paid yet",
  },
  {
    icon: logo("gmail"),
    name: "Send Email",
    does: "From the workshop’s own Gmail",
    gave: "Reminder sent to the customer",
  },
];

const FEATURES = [
  {
    icons: ["googleform", "google-sheets", "gmail"].map(logo),
    title: "Connect what you already use",
    text: "Start from a Google Form, a changed row in Google Sheets, a time of day or a message from another service. Then read, add and update rows, send emails from your Gmail, or call any web address.",
  },
  {
    icons: <UserCheckIcon size={ICON} />,
    title: "Stay in charge of what goes out",
    text: "An Approval step stops the workflow until you have read and changed a text and said yes. A dashboard shows each run, what it did and where something went wrong.",
  },
  {
    icons: ["openai", "anthropic", "gemini"].map(logo),
    title: "Let an AI write the draft",
    text: "If you want, add an AI step that uses your own key for OpenAI, Anthropic or Google Gemini. It gets only what you put into that step.",
  },
];

/** Google wants to read here why we ask for each permission. */
const GOOGLE = [
  {
    what: "Sign in with Google",
    uses: "Your name, email address and picture, to make your account and show who is signed in.",
    cannot: "See your files, emails or contacts.",
  },
  {
    what: "Google Sheets",
    uses: "Only the spreadsheets that you choose in Google’s own window. It reads, adds, changes, deletes and formats rows there and can add columns, as your workflow says.",
    cannot: "Open or list any other file in your Drive.",
  },
  {
    what: "Google Forms",
    uses: "Only the forms that you choose in Google’s own window. It looks for new answers every few minutes, reads them with their questions, and changes nothing in the form.",
    cannot: "Open or list any other form or file in your Drive.",
  },
  {
    what: "Gmail",
    uses: "The right to send emails from your address, with the text that your workflow gives.",
    cannot: "Read, search or delete anything in your mailbox.",
  },
];

export function HomePage() {
  return (
    <SitePage opening={<Opening />}>
      <div className={WIDTH}>
        <Example />
      </div>
      <section className={`${WIDTH} py-14 md:py-17`}>
        <Title>What you can build with it</Title>
        <div className="mt-6 grid gap-8 md:grid-cols-3 md:gap-9">
          {FEATURES.map(({ icons, title, text }) => (
            <div key={title}>
              <div aria-hidden className="mb-3 flex gap-3">
                {icons}
              </div>
              <h3 className="mb-1.5 font-semibold text-lg">{title}</h3>
              <p className="text-muted-foreground">{text}</p>
            </div>
          ))}
        </div>
      </section>
      <section id={GOOGLE_DATA} className="bg-muted py-14 md:py-17">
        <div className={WIDTH}>
          <Title>What Guideboard does with your Google account</Title>
          <p className="max-w-2xl">
            It asks for a permission only when you add a step that needs it. You
            can take it back at any time.
          </p>
          <dl className="my-6 border-t">
            {GOOGLE.map(({ what, uses, cannot }) => (
              <div
                key={what}
                className="grid gap-x-8 gap-y-1.5 border-b py-4.5 md:grid-cols-[15rem_1fr_1fr]"
              >
                <dt className="font-semibold">{what}</dt>
                <dd>
                  <Label>It uses</Label>
                  {uses}
                </dd>
                <dd>
                  <Label>It cannot</Label>
                  {cannot}
                </dd>
              </div>
            ))}
          </dl>
          <p>
            We never sell this data, show ads with it or train an AI on it.{" "}
            <SiteLink href="/privacy">The privacy policy</SiteLink> says what we
            save and for how long.
          </p>
        </div>
      </section>
      <section className={`${WIDTH} py-14 md:py-17`}>
        <Title>Open by invitation</Title>
        <p className="max-w-2xl">
          We are starting with a few customers, so that we can help each one set
          up their first workflow. Write to <Contact /> to join.
        </p>
      </section>
    </SitePage>
  );
}

const Opening = () => (
  <div className={`${WIDTH} pt-11 pb-48`}>
    <h1 className="mb-4.5 max-w-3xl text-balance font-bold text-4xl leading-[1.08] tracking-tight md:text-5xl">
      The work between your forms, sheets and emails does itself
    </h1>
    <p className="max-w-xl text-lg">
      Guideboard is a workflow builder. You draw the steps once, connect your
      own Google account, and it carries them out each time a form is sent, a
      sheet changes or a date arrives.
    </p>
    <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3.5">
      <SignIn>Sign in to Guideboard</SignIn>
      <a href={`#${GOOGLE_DATA}`} className="underline underline-offset-4">
        What it does with your Google account
      </a>
    </div>
  </div>
);

const Example = () => (
  <figure className="-mt-37 rounded-xl border bg-[radial-gradient(var(--border)_1.4px,transparent_1.5px)] bg-[length:20px_20px] bg-muted p-6">
    <ol className="grid gap-6 lg:grid-cols-5 lg:gap-7">
      {EXAMPLE.map(({ icon, name, does, gave }) => (
        <li
          key={name}
          className="group relative flex gap-3.5 rounded-lg border bg-card p-4 lg:flex-col lg:gap-3"
        >
          <span aria-hidden>{icon}</span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{name}</p>
            <p className="text-muted-foreground text-sm">{does}</p>
            <p className="mt-2.5 border-t pt-2.5 text-sm">{gave}</p>
          </div>
          {/* The line to the next step: down on a phone, and else to the right. */}
          <span
            aria-hidden
            className="absolute top-full left-7 h-6.5 w-0.5 bg-[#1264d1] group-last:hidden lg:top-9 lg:left-full lg:h-0.5 lg:w-7.5"
          />
        </li>
      ))}
    </ol>
    <figcaption className="mt-4 text-muted-foreground text-sm">
      An example: a workshop that no longer looks for late payments by hand. The
      job is made up.
    </figcaption>
  </figure>
);

const Title = ({ children }: { children: string }) => (
  <h2 className="mb-3.5 text-balance font-bold text-2xl tracking-tight md:text-3xl">
    {children}
  </h2>
);

const Label = ({ children }: { children: ReactNode }) => (
  <span className="block text-muted-foreground text-sm">{children}</span>
);
