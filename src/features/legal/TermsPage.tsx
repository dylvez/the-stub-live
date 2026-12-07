import { Link } from 'react-router-dom';
import { ContactLine, LegalLayout, LegalSection } from './LegalLayout';
import { MINIMUM_AGE, OPERATOR, OPERATOR_PLACE } from './legal';

const list = 'list-disc space-y-2 pl-5';
const link = 'underline underline-offset-4';

/** The terms for using The Stub Live, in plain words. */
export function TermsPage(): React.JSX.Element {
  return (
    <LegalLayout title="Terms" description="The terms for using The Stub Live, in plain words.">
      <p className="mt-6">
        The Stub Live is a free, personal project run by {OPERATOR} in {OPERATOR_PLACE}. By using it,
        you agree to these terms. How your information is handled is on the{' '}
        <Link to="/privacy" className={link}>Privacy</Link> page.
      </p>

      <LegalSection id="who" title="Who can use it">
        <p>
          You need to be {MINIMUM_AGE} or older. If you are under 18, you need a parent's or guardian's
          permission. You sign in with your own Google account, and you are responsible for what happens
          under it.
        </p>
      </LegalSection>

      <LegalSection id="yours" title="What you add is yours">
        <p>
          You keep ownership of the shows, words and photos you add. You give The Stub Live permission to
          store them and show them as you choose (only to you, or to other people if you make a show
          public), and only to run the app.
        </p>
        <p>
          Only add photos and words you have the right to share. Don't post other people's private
          information, such as their contact details, without their permission.
        </p>
      </LegalSection>

      <LegalSection id="dont" title="Please don't">
        <ul className={list}>
          <li>Break the law, or help anyone else to.</li>
          <li>Harass, threaten or impersonate anyone.</li>
          <li>Invite anyone to a show except the people who were there with you, or who are going with you.</li>
          <li>Post spam, hateful material, or anything sexual involving minors.</li>
          <li>
            Try to get around the app's daily limits or security, copy the app's data in bulk, or use
            the app's keys or connections to other services for anything else.
          </li>
          <li>Upload anything harmful, such as malware.</li>
        </ul>
      </LegalSection>

      <LegalSection id="info" title="Show information can be wrong">
        <p>
          Listings, times, prices, ticket links, venue details and wheelchair-access information come from
          other services and from venues' own websites. Answers from The Roadie and the briefings are
          written by AI. Any of it can be out of date or wrong, so check with the venue or ticket seller
          before you buy tickets or travel, especially if access matters to you.
        </p>
        <p>
          The Stub Live doesn't sell tickets. When you buy tickets through a link, the sale is between you
          and that seller, on their terms.
        </p>
      </LegalSection>

      <LegalSection id="availability" title="Availability">
        <p>
          The Stub Live is free and is offered as it is. It may change, pause or stop. If it is going to
          stop, the aim is to give notice and time to download your archive first.
        </p>
      </LegalSection>

      <LegalSection id="ending" title="Ending">
        <p>
          You can delete your account at any time from your{' '}
          <Link to="/profile" className={link}>Profile</Link>. An account that breaks these terms may be
          suspended or deleted.
        </p>
      </LegalSection>

      <LegalSection id="liability" title="Responsibility">
        <p>
          As far as the law allows, The Stub Live comes with no guarantees, and {OPERATOR} isn't
          responsible for losses that come from using it, such as missed shows, tickets bought on the
          strength of wrong information, or lost data. Nothing here limits rights you have under the law
          that can't be limited.
        </p>
      </LegalSection>

      <LegalSection id="law" title="Law">
        <p>The laws of Virginia, in the United States, apply to these terms.</p>
      </LegalSection>

      <LegalSection id="changes" title="Changes to these terms">
        <p>
          If these terms change in a way that matters, the date at the top changes. Using the app after
          that means you accept the new terms.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="Contact">
        <ContactLine />
      </LegalSection>
    </LegalLayout>
  );
}
