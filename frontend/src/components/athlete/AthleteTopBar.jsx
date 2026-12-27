import React from 'react';
import { Link, useNavigate } from 'react-router-dom';

import playspotLogo from '../../assets/playspot-logo.png';
import Icon from '../Icons';
import { clearToken } from '../../calls/api';
import { useCurrentUser } from '../../providers/CurrentUserProvider';

// ==========================================
// HORNÍ LIŠTA SPORTOVCE
// ==========================================
//
// Sportovec má podle návrhu horní lištu (provozovatel boční panel).
// Stejnou lištu bude mít i úvodní obrazovka, až se sjednotí s App.jsx.
//
// Odhlášení patří do lišty, ne jen na úvodní obrazovku: lištu mají
// všechny obrazovky sportovce, takže se odhlásí odkudkoli. Značka
// s iniciálami vede na profil.

export default function AthleteTopBar({ active = 'hledat' }) {
  const { initials, fullName } = useCurrentUser();
  const navigate = useNavigate();

  function odhlasit() {
    clearToken();
    navigate('/prihlaseni', { replace: true });
  }

  return (
    <header className="athlete-topbar">
      <div className="athlete-topbar-left">
        <Link to="/hledat" className="athlete-topbar-logo">
          <img src={playspotLogo} alt="PLAY SPOT" />
        </Link>

        <nav className="athlete-topbar-tabs" aria-label="Hlavní navigace">
          <Link
            to="/hledat"
            className={`athlete-topbar-tab ${active === 'hledat' ? 'active' : ''}`}
          >
            Hledat
          </Link>

          <Link
              to="/moje-rezervace"
              className={`athlete-topbar-tab ${active === 'rezervace' ? 'active' : ''}`}
              aria-current={active === 'rezervace' ? 'page' : undefined}
            >
              Moje rezervace
            </Link>
        </nav>
      </div>

      <div className="athlete-topbar-right">
        <button
          type="button"
          className="athlete-topbar-bell"
          aria-label="Oznámení"
          title="Oznámení budou doplněna"
        >
          <Icon name="bell" size={20} />
        </button>

        <Link
          to="/muj-profil"
          className="athlete-topbar-avatar"
          title={fullName}
          aria-label="Můj profil"
          aria-current={active === 'profil' ? 'page' : undefined}
        >
          {initials}
        </Link>

        <button
          type="button"
          className="athlete-topbar-logout"
          onClick={odhlasit}
          title="Odhlásit se"
        >
          <Icon name="logout" size={18} />
          {/* Na telefonu zůstane jen ikona, na řádek se text nevejde. */}
          <span className="athlete-topbar-logout-text">Odhlásit se</span>
        </button>
      </div>
    </header>
  );
}
