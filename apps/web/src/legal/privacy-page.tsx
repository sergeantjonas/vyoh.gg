import { RUM_RETENTION_DAYS } from '@vyoh/shared';
import { ContactLink, LEGAL_LINK_CLASS, LegalPage, LegalSection } from './legal-page';

/** Says what the site really keeps, so a change to that changes this page too. */
export function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy"
      updated="30 December 2026"
      intro="vyoh.gg is the personal gaming dashboard of Jonas Sergeant, in Belgium. You need no account to read it, there are no ads, and nothing follows you to other sites."
    >
      <LegalSection title="When you visit">
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>
            <strong className="text-foreground">Server logs.</strong> The web server writes down
            each request: your IP address, the page, the page you came from, the time and your
            browser. I use them to keep the site running and safe. They are deleted after about two
            weeks.
          </li>
          <li>
            <strong className="text-foreground">Page speed.</strong> Your browser sends how fast a
            page was, which kind of page, and whether it was a phone or a computer. That is stored
            without your IP address or anything else that says who you are, and deleted after{' '}
            {RUM_RETENTION_DAYS} days.
          </li>
          <li>
            <strong className="text-foreground">Errors.</strong> When something breaks, a report
            goes to Sentry, which stores it in Germany. It has the error, the address of the page
            and of the one before it, your browser, and what the page did just before. Your IP
            address and cookies are left out.
          </li>
          <li>
            <strong className="text-foreground">In your own browser.</strong> The site remembers
            things such as your filters, the pages you last opened from the search and whether sound
            is on. They stay in your browser, and you can clear them there.
          </li>
        </ul>
        <p>
          Reading the site sets no cookies. Starting to sign in sets a short-lived one and sends you
          to GitHub, which tells the site your GitHub name. Only I can finish signing in, and that
          sets a second cookie.
        </p>
      </LegalSection>

      <LegalSection title="Pictures and videos from Steam">
        <p>
          Some pictures and videos on the Steam pages and the home page come straight from
          Steam&apos;s servers. Valve then sees your IP address, as with any site that you open. Its{' '}
          <a href="https://store.steampowered.com/privacy_agreement/" className={LEGAL_LINK_CLASS}>
            privacy policy
          </a>{' '}
          says what it does with that.
        </p>
      </LegalSection>

      <LegalSection title="When you played with me">
        <p>
          The League of Legends pages show my own matches. A match has ten players, so the Riot IDs
          and the game statistics of the others are stored and shown as well. My profile names the
          people I play with most. During a live game, the site also shows the rank and the champion
          mastery of the players in it. A player whom the game hides stays hidden during the game.
          Once it is over, the match shows the names that Riot gives. All of this comes from the
          official Riot Games API.
        </p>
        <p>
          Matches are kept for as long as the site exists. If you do not want your name here, write
          to me and I will take it out. It can stay in backups for about a month after that.
        </p>
      </LegalSection>

      <LegalSection title="Where it is and who sees it">
        <p>
          The site and its database run on a server that I rent from netcup in Germany. Backups are
          kept there for two weeks, and encrypted copies at Backblaze in the EU for about a month. I
          sell nothing, and share nothing with anyone but the services named on this page.
        </p>
      </LegalSection>

      <LegalSection title="Your rights">
        <p>
          I use this data because I have a legitimate interest in running the site and in showing my
          own games. You can ask me what I have about you, and ask me to correct it, delete it or
          stop using it: <ContactLink />. If you are not happy with my answer, you can complain to
          the{' '}
          <a href="https://www.dataprotectionauthority.be/" className={LEGAL_LINK_CLASS}>
            Belgian Data Protection Authority
          </a>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
