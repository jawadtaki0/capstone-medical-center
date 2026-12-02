import PublicPage from "../components/PublicPage.jsx";
import "./privacy.css";

export default function PrivacyPolicyPage() {
  return (
    <PublicPage>
      <article
        className="container privacy-policy"
        aria-labelledby="privacy-title"
      >
        <div className="request-card">
          <h1 id="privacy-title">Privacy Policy</h1>
          <p>
            Last updated <time dateTime="2026-12-02">2 December 2026</time>
          </p>
          <p>
            This policy explains how Cedar Medical Center handles information
            when you use the website, request an appointment, or access Lab
            results. You can browse the public website without an account.
          </p>

          <h2>What we collect and why</h2>
          <p>
            For an account, we use your email, username, phone number, and
            password. We store a one-way password hash. For patient profiles,
            including profiles you manage for a child, we use names, date of
            birth, gender, and contact details so staff can find the right
            record.
          </p>
          <p>
            When you request an appointment, we use the patient details and
            session you choose so reception can review your request and contact
            you. You can submit a guest request without creating an account. If
            you reschedule or cancel a booking online, Cedar records the change
            so reception and the patient&apos;s account show the same
            appointment. Cedar uses a sign-in cookie to keep you signed in and
            uses request information to limit repeated attempts and protect the
            service.
          </p>

          <h2>How we send emails</h2>
          <p>
            Cedar uses Amazon Simple Email Service (Amazon SES) to send emails
            from Cedar’s sender address. These cover account activation,
            password reset and email address verification, notices that a Lab
            report is ready, and changes to a booking such as a reschedule or a
            cancellation.
          </p>
          <p>
            Amazon SES processes the recipient address and message, which may
            contain a one-time Cedar account link. Lab-ready emails ask you to
            sign in and do not include the report itself. You do not give Cedar
            access to your mailbox.
          </p>

          <h2>Ask Cedar</h2>
          <p>
            Ask Cedar answers questions about published hours, services and
            doctors. Some matching runs in your browser, and your question is
            sent to Cedar&apos;s website server to find a published answer.
            Cedar does not keep the text of your question. When you are signed
            in, Ask Cedar shows only the bookings and released reports that your
            account is allowed to see. It does not give medical advice.
          </p>

          <h2>Lab results and WhatsApp</h2>
          <p>
            Cedar Staff handles Lab orders and results. Draft reports and
            internal Lab records stay in the Staff system. Cedar encrypts the
            online copy of a released PDF and checks that you are signed in and
            authorized for that patient each time you download it. A shared
            phone number alone does not give someone access. If Cedar withdraws
            a report, future online downloads are blocked.
          </p>
          <p>
            Reception may manually send phone verification codes, recovery
            messages, booking confirmations and Lab updates through WhatsApp. A
            released report may be attached when sent to a verified contact.
            WhatsApp handles messages sent through its service. Keep tracking
            links, account links, and reports you receive private.
          </p>

          <h2>Where information is handled</h2>
          <p>
            Vercel hosts the website, Render runs the online service, and
            MongoDB Atlas stores online records. Cedar Staff also keeps
            operational records locally. Staff access depends on their assigned
            duties.
          </p>

          <h2>Account deletion and questions</h2>
          <p>
            You can delete your online account from My account by confirming
            your password. This removes your online sign-in and profile access,
            including access to Lab downloads, and signs you out on all devices.
            This action does not erase appointment records, clinical records, or
            copies of reports that were already downloaded or sent.
          </p>
          <p>
            Account activation, password-reset and email-verification links
            expire after 30 minutes. You can track an appointment request online
            for up to 30 days after the requested session ends.
          </p>
          <p>
            For privacy questions or to ask about information Cedar holds, call
            Cedar Reception at <a href="tel:+96181814554">+961 81 814 554</a>.
            Reception will direct your request to the appropriate person.
          </p>
        </div>
      </article>
    </PublicPage>
  );
}
