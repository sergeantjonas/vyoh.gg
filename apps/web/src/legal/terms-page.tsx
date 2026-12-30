import { Link } from '@tanstack/react-router';
import { ContactLink, LEGAL_LINK_CLASS, LegalPage, LegalSection } from './legal-page';

export function TermsPage() {
  return (
    <LegalPage
      title="Terms of service"
      updated="30 December 2026"
      intro="vyoh.gg is a personal project of Jonas Sergeant. By using it, you agree to what is on this page."
    >
      <LegalSection title="What it is">
        <p>
          The site shows my own League of Legends and Steam activity. It is free, it has no ads, and
          you cannot look up other players or make an account.
        </p>
      </LegalSection>

      <LegalSection title="What you can expect">
        <p>
          I run the site as a hobby and offer it as it is. The data comes from Riot Games and Valve
          and can be late, incomplete or wrong. The site can change, break or stop at any time. As
          far as the law allows, I am not liable for damage from using it.
        </p>
      </LegalSection>

      <LegalSection title="What I ask of you">
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>Do not try to break the site, get around its limits or sign in as me.</li>
          <li>Do not collect its data automatically in large amounts.</li>
          <li>Do not use it to harass players whose names are in a match.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Riot Games and Valve">
        <p>
          Art, names and data of League of Legends belong to Riot Games. Art and names of the games
          on Steam belong to their makers. vyoh.gg is not made or endorsed by Riot Games or Valve.
          The full notice of Riot Games is under{' '}
          <Link to="/status" hash="disclaimers" className={LEGAL_LINK_CLASS}>
            Disclaimers
          </Link>
          .
        </p>
      </LegalSection>

      <LegalSection title="Your data and questions">
        <p>
          The{' '}
          <Link to="/privacy" className={LEGAL_LINK_CLASS}>
            privacy page
          </Link>{' '}
          says what the site keeps. For anything else, write to <ContactLink />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
