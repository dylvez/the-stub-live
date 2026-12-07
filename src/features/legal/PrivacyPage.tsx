import { Link } from 'react-router-dom';
import { ContactLine, LegalLayout, LegalSection } from './LegalLayout';
import { MINIMUM_AGE, OPERATOR, OPERATOR_PLACE } from './legal';
import { APP_CHECK_SITE_KEY } from '@/services/firebase/config';

const list = 'list-disc space-y-2 pl-5';
const link = 'underline underline-offset-4';

/** What the app keeps about a person, who else sees it, and how to get it or delete it. */
export function PrivacyPage(): React.JSX.Element {
  return (
    <LegalLayout title="Privacy" description="What The Stub Live keeps about you, who else sees it, and how to download or delete it.">
      <p className="mt-6">
        The Stub Live is a personal project run by {OPERATOR} in {OPERATOR_PLACE}. This page says what
        the app keeps about you, who else sees it, and how to get a copy or delete it.
      </p>

      <div className="mt-6 border-2 border-stub-border p-4">
        <h2 className="font-mono text-sm font-bold uppercase tracking-wide text-stub-text">In short</h2>
        <ul className={`${list} mt-2`}>
          <li>Your shows are yours. Private shows are seen by no one else.</li>
          <li>No ads, no analytics, no advertising cookies. Your information is never sold.</li>
          <li>You can download everything or delete your account at any time, from your <Link to="/profile" className={link}>Profile</Link>.</li>
        </ul>
      </div>

      <LegalSection id="keeps" title="What the app keeps">
        <ul className={list}>
          <li>
            <strong>From Google, when you sign in:</strong> your name, email address and profile picture.
            Your email address stays with the sign-in service and is never shown to anyone.
          </li>
          <li>
            <strong>Your profile:</strong> your name, a handle, your picture and an optional short bio.
            Other signed-in people can see it.
          </li>
          <li>
            <strong>Your Showbook:</strong> the shows you add, with what you write about them (ratings,
            notes, private notes, setlists, links) and any photos you add; lists you import; playlists
            you make; and your notes on venues.
          </li>
          <li>
            <strong>Daily counts</strong> of how often you use the features that cost money to run (The
            Roadie, briefings, ticket and picture lookups), so each person's daily limit can be applied.
          </li>
          <li>
            <strong>On your device only:</strong> the place you browse shows near, your settings, and
            copies of pages and of your shows so the app works offline. Signing out clears your shows
            from the device. If you press "Use my location" and allow it, your device's location is used
            to find shows near you; it is not stored on the app's servers.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="who-sees" title="Who can see your shows">
        <ul className={list}>
          <li><strong>Private:</strong> only you.</li>
          <li>
            <strong>Public:</strong> anyone signed in to The Stub Live can see the show, react to it and
            comment on it. Its photos can be seen by anyone who has their web address.
          </li>
          <li><strong>Friends only:</strong> works like Private for now.</li>
        </ul>
        <p>
          Every show you add starts as private. You choose to make one public, and you can change it
          later.
        </p>
      </LegalSection>

      <LegalSection id="services" title="Other services the app uses">
        <p>To work, the app sends some information to these services:</p>
        <ul className={list}>
          <li>
            <strong>Google Firebase</strong> (part of Google Cloud) stores your account, your shows and
            your photos, and runs the app's servers.
          </li>
          <li>
            <strong>Google Maps, Places and YouTube</strong> receive venue names, places you search for
            and artist names, to show maps, venue details (including wheelchair access) and videos.
          </li>
          <li>
            <strong>Ticketmaster</strong> receives the area you are browsing (a point and a distance) and
            words you search for, to list upcoming shows.
          </li>
          <li>
            <strong>MusicBrainz</strong> receives artist names, for details about artists.
          </li>
          <li>
            <strong>setlist.fm</strong> receives artist and venue names, through the app's server, for
            setlists.
          </li>
          {APP_CHECK_SITE_KEY && (
            <li>
              <strong>Google reCAPTCHA</strong> runs on every page to check that requests come from the
              real app and not from a script, which keeps the app's costs and limits fair. It reads
              details of your browser and device and sets its own cookie for that purpose. Google's{' '}
              <a href="https://policies.google.com/privacy" className={link}>privacy policy</a> and{' '}
              <a href="https://policies.google.com/terms" className={link}>terms</a> apply to it.
            </li>
          )}
          <li>
            <strong>Perplexity</strong>, an AI service, receives your questions to The Roadie with the area
            you are browsing, and artist, venue and show names for briefings and for finding artist pictures
            and ticket links. It receives a summary of
            the shows in your Showbook only if you turn that on in The Roadie; it is off to begin with.
          </li>
        </ul>
        <p>
          When your browser contacts these services directly, they also see your IP address and browser
          details, as with any website, and their own privacy policies apply. The app also reads the
          public show listings on some venues' own websites; nothing about you is sent to them. The
          people who run the app choose which venue websites are read and may take a listing out. They
          do this in a part of the app that shows nothing about the people who use it.
        </p>
      </LegalSection>

      <LegalSection id="never" title="What the app does not do">
        <ul className={list}>
          <li>Show ads, or let advertisers or data brokers have your information.</li>
          <li>
            Use analytics, advertising cookies or tracking pixels.
            {APP_CHECK_SITE_KEY && ' (Google reCAPTCHA, above, is the one outside script that sets a cookie, and only to tell people from scripts.)'}
          </li>
          <li>Sell your information, or share it except as this page describes.</li>
        </ul>
      </LegalSection>

      <LegalSection id="how-long" title="How long it's kept">
        <p>
          Until you delete it. Deleting a show deletes it and its photos. Deleting your account deletes
          your shows, photos, profile, imports, playlists, venue notes and daily counts, your reactions
          and comments on other people's shows, and your sign-in account. Google keeps the servers'
          technical logs, which can include IP addresses, for a limited time.
        </p>
      </LegalSection>

      <LegalSection id="choices" title="Your choices">
        <ul className={list}>
          <li><strong>Get a copy:</strong> Profile, then "Download my archive": your shows and notes in one file, and your photos a year at a time.</li>
          <li><strong>Delete your account:</strong> Profile, then "Delete my account". It can't be undone.</li>
          <li><strong>Change who sees a show:</strong> edit the show.</li>
          <li><strong>Anything else</strong>, such as correcting something: see Contact below.</li>
        </ul>
      </LegalSection>

      <LegalSection id="children" title="Children">
        <p>
          The Stub Live is not for children under {MINIMUM_AGE}. If an account turns out to belong to a
          child under {MINIMUM_AGE}, it will be deleted.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="Changes to this page">
        <p>
          If this page changes in a way that matters, the date at the top changes. Changes apply from that
          date.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="Contact">
        <ContactLine />
      </LegalSection>
    </LegalLayout>
  );
}
