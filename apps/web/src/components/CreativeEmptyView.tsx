import React from 'react';
import { GoogleSignInButton } from './AccountMenu';
import type { CloudAccount } from '../hooks/useCloudAccount';

const websiteBase = import.meta.env.DEV
  ? 'https://anything.universallabs.space/about/'
  : `${import.meta.env.BASE_URL}about/`;

interface CreativeEmptyViewProps {
  account: CloudAccount;
}

export const CreativeEmptyView: React.FC<CreativeEmptyViewProps> = ({ account }) => (
  <section className="mind-empty welcome-scene">
    <div className="welcome-inner">
      <div className="welcome-copy">
        <h1 className="welcome-headline">
          Your collection
          <br />
          starts here.
        </h1>
        <p className="welcome-description">
          Save a link, note, credential, or image — synced cleanly across every screen.
        </p>

        {!account.user && (
          <div className="mind-empty-actions">
            <GoogleSignInButton
              onClick={() => void account.signIn()}
              disabled={account.busy || account.loading}
            />
          </div>
        )}

        {account.error && (
          <p className="account-error" role="alert">
            {account.error}
          </p>
        )}

        <nav className="welcome-links" aria-label="About Anything">
          <a href={websiteBase} target="_blank" rel="noopener noreferrer">
            About Anything
          </a>
          <a href={`${websiteBase}blog/`} target="_blank" rel="noopener noreferrer">
            Guides &amp; Blog
          </a>
          <a href={`${websiteBase}privacy`} target="_blank" rel="noopener noreferrer">
            Privacy Policy
          </a>
          <a href={`${websiteBase}terms`} target="_blank" rel="noopener noreferrer">
            Terms &amp; Conditions
          </a>
        </nav>
      </div>
      <div className="welcome-space-art" aria-hidden="true">
        <img
          className="welcome-art-light"
          src={`${import.meta.env.BASE_URL}welcome-web-light.webp`}
          width="1408"
          height="792"
          alt=""
          decoding="async"
        />
        <img
          className="welcome-art-dark"
          src={`${import.meta.env.BASE_URL}welcome-web-dark.webp`}
          width="1408"
          height="792"
          alt=""
          decoding="async"
        />
      </div>
    </div>
  </section>
);
