import playspotLogo from "./assets/playspot-logo.png";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import {
  BrowserRouter,
  NavLink,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";

// Přihlášení, registrace a obnova hesla (obrazovky z Figmy) a práce s tokenem
import App from "./App";
import { SIGNED_OUT_EVENT, apiFetch, clearToken, getToken } from "./calls/api";
import { countPendingReservations } from "./calls/reservations";

// Komponenty
import Icon from "./components/Icons";

// Stránky aplikace
import VenueList from "./screens/operator/VenueList";
import VenueForm from "./screens/operator/VenueForm";
import VenueDetail from "./screens/operator/VenueDetail";
import SportsGroundDetail from "./screens/operator/SportsGroundDetail";
import OpeningHoursPricing from "./screens/operator/OpeningHoursPricing";
import ReservationOverview from "./screens/operator/ReservationOverview";
import ReservationDetail from "./screens/operator/ReservationDetail";
import SearchResults from "./screens/athlete/SearchResults";
import ReservationSummary from "./screens/athlete/ReservationSummary";
import AthleteSportsGroundDetail from "./screens/athlete/AthleteSportsGroundDetail";
import MyReservations from "./screens/athlete/MyReservations";
import RateReservation from "./screens/athlete/RateReservation";
import SportsGroundRatings from "./screens/athlete/SportsGroundRatings";
import AthleteProfile from "./screens/athlete/AthleteProfile";
import ProfileForm from "./components/profile/ProfileForm";

// Pomocné funkce
import { pragueToday } from "./utils/slotDates";

// Styly
import "./style.css";

// ==========================================
// HLAVNÍ ROZLOŽENÍ APLIKACE
// ==========================================

// Hlídá přístup: bez přihlášení (bez tokenu) přesměruje na přihlašovací stránku
function RequireAuth({ children }) {
  const navigate = useNavigate();

  useEffect(() => {
    const goToSignIn = () => navigate("/prihlaseni", { replace: true });
    window.addEventListener(SIGNED_OUT_EVENT, goToSignIn);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, goToSignIn);
  }, [navigate]);

  if (!getToken()) {
    return <Navigate to="/prihlaseni" replace />;
  }
  return children;
}

function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    setMenuOpen(false);
  }, [location.key]);

  // Přihlášený uživatel (jméno a role v dolní části menu)
  const [me, setMe] = useState(null);

  // Nepodařilo se načíst přihlášeného uživatele (např. neběží backend)
  const [meFailed, setMeFailed] = useState(false);

  // Počet rezervací, které čekají na potvrzení (odznak u položky Přehled).
  // Načítá se při každé změně stránky, takže po potvrzení nebo zamítnutí
  // rezervace číslo hned klesne.
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    apiFetch("/auth/user/getMe")
      .then((data) => setMe(data.user || data))
      .catch((e) => {
        // Token vypršel nebo není platný -> odhlásit a poslat na přihlášení
        if (e.status === 401) {
          clearToken();
          navigate("/prihlaseni", { replace: true });
          return;
        }
        setMeFailed(true);
      });
  }, []);

  useEffect(() => {
    // Počet čekajících rezervací zajímá jen provozovatele
    if (me?.role !== "operator") return undefined;

    let cancelled = false;

    countPendingReservations(pragueToday())
      .then((count) => {
        if (!cancelled) setPendingCount(count);
      })
      .catch(() => {
        // Odznak je jen pomůcka, při chybě se nezobrazí.
      });

    return () => {
      cancelled = true;
    };
  }, [location.pathname, me?.role]);

  const odhlasit = () => {
    clearToken();
    navigate("/prihlaseni", { replace: true });
  };

  const initials = me
    ? `${me.firstName?.[0] || ""}${me.surName?.[0] || ""}`.toUpperCase()
    : "";

  // Trasy provozovatele (Přehled, Areály, Profil) jsou jen pro roli provozovatel.
  // Dokud se role nenačte, nezobrazuje se nic, aby sportovci neproblikl panel provozovatele.
  if (meFailed) {
    return (
      <div className="app">
        <main className="content">
          <p>
            Nepodařilo se načíst přihlášeného uživatele. Zkus to prosím později.
          </p>
          <button type="button" onClick={odhlasit}>
            Odhlásit se
          </button>
        </main>
      </div>
    );
  }

  if (!me) {
    return null;
  }

  if (me.role !== "operator") {
    return <Navigate to="/hledat" replace />;
  }

  return (
    <div className="app operator-layout">
      {/* ====================================
          BOČNÍ MENU
          ==================================== */}

      <aside className={menuOpen ? "sidebar-open sidebar" : "sidebar"}>
        {/* LOGO PLAY SPOT */}
        <div className="sidebar-header">
          <Link className="brand" to="/arealy">
            <img src={playspotLogo} alt="PLAY SPOT" className="playspot-logo" />
          </Link>
          <button
            className="sidebar-toggle"
            type="button"
            aria-label={menuOpen ? "Zavřít navigaci" : "Otevřít navigaci"}
            aria-expanded={menuOpen}
            aria-controls="operator-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span className="sidebar-toggle-icon" aria-hidden="true"></span>
          </button>
        </div>

        {/* NAVIGACE */}
        <div className="sidebar-panel" id="operator-menu">
          <nav aria-label="Hlavní navigace">
            {/* PŘEHLED */}

            <NavLink
              to="/prehled"
              className={({ isActive }) =>
                "nav-link " + (isActive ? "active" : "")
              }
            >
              <Icon name="home" size={16} />
              Přehled
              {pendingCount > 0 && (
                <span
                  className="nav-count"
                  aria-label={`Čeká na potvrzení: ${pendingCount}`}
                >
                  {pendingCount}
                </span>
              )}
            </NavLink>

            {/* AREÁLY */}

            <NavLink
              to="/arealy"
              className={({ isActive }) =>
                "nav-link " + (isActive ? "active" : "")
              }
            >
              <Icon name="pin" size={21} />
              Areály
            </NavLink>

            {/* PROFIL */}

            <NavLink
              to="/profil"
              className={({ isActive }) =>
                "nav-link " + (isActive ? "active" : "")
              }
            >
              <Icon name="user" size={21} />
              Profil
            </NavLink>
          </nav>

          {/* ==================================
            PROFIL PROVOZOVATELE
            ================================== */}

          <div className="sidebar-footer">
            <span className="avatar">{initials}</span>

            <div className="sidebar-user-info">
              <strong>{me ? `${me.firstName} ${me.surName}` : ""}</strong>
              <small>
                {me?.role === "operator"
                  ? "Provozovatel"
                  : me?.role === "athlete"
                    ? "Sportovec"
                    : ""}
              </small>
            </div>

            <span
              className="sidebar-logout"
              title="Odhlásit se"
              role="button"
              tabIndex={0}
              onClick={odhlasit}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") odhlasit();
              }}
            >
              <Icon name="logout" size={19} />
            </span>
          </div>
        </div>
      </aside>

      {/* ====================================
          HLAVNÍ ČÁST APLIKACE
      ==================================== */}

      <div className="main">
        {/* ==================================
            OBSAH APLIKACE
        ================================== */}

        <main className="content">
          <Routes>
            {/* Výchozí přesměrování */}
            <Route path="/" element={<Navigate to="/arealy" replace />} />

            {/* Přehled rezervací provozovatele a detail rezervace (US-09) */}
            <Route path="/prehled" element={<ReservationOverview />} />

            <Route
              path="/prehled/rezervace/:reservationId"
              element={<ReservationDetail />}
            />

            {/* Seznam areálů */}
            <Route path="/arealy" element={<VenueList />} />

            {/* Vytvoření nového areálu */}
            <Route path="/arealy/novy" element={<VenueForm />} />

            {/* Úprava existujícího areálu */}
            <Route
              path="/arealy/:id/upravit"
              element={<VenueForm key="edit" />}
            />

            <Route
              path="/arealy/:id/sportoviste/:sportsGroundId/nastaveni"
              element={<OpeningHoursPricing />}
            />

            {/* Detail sportoviště – otevírací doba, ceník a náhled slotů */}
            <Route
              path="/arealy/:id/sportoviste/:sportsGroundId"
              element={<SportsGroundDetail />}
            />

            {/* Detail konkrétního areálu */}
            <Route path="/arealy/:id" element={<VenueDetail />} />

            <Route path="/profil" element={<ProfileForm onSaved={setMe} />} />

            {/* Neznámá URL */}
            <Route path="*" element={<Navigate to="/arealy" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

// ==========================================
// SPUŠTĚNÍ REACT APLIKACE
// ==========================================

function Root() {
  return (
    <Routes>
      {/* Přihlášení, registrace, obnova hesla a úvodní stránka sportovce.
          Všechny cesty sdílí jednu komponentu App, takže se její stav nezahazuje při přepínání. */}
      <Route element={<App />}>
        <Route path="/prihlaseni" element={null} />
        <Route path="/prihlaseni/:provider" element={null} />
        <Route path="/registrace" element={null} />
        <Route path="/registrace/role" element={null} />
        <Route path="/zapomenute-heslo" element={null} />
        <Route path="/obnova-hesla/:token" element={null} />
        <Route path="/hledat" element={null} />
      </Route>

      {/* Výsledky vyhledávání (sportovec) – má vlastní horní lištu, proto
          stojí mimo Layout s bočním panelem provozovatele.
          Pozor: kdyby se cesta /hledat výše změnila na "/hledat/*",
          přebila by tuhle obrazovku komponenta App. */}
      <Route
        path="/hledat/vysledky"
        element={
          <RequireAuth>
            <SearchResults />
          </RequireAuth>
        }
      />

      {/* Souhrn rezervace (sportovec) – co se rezervuje, nese adresa:
          ?sportoviste=<uuid>&datum=2026-11-03&cas=17:00.
          Stejně jako výsledky vyhledávání má horní lištu, ne boční panel. */}
      <Route
        path="/rezervace/nova"
        element={
          <RequireAuth>
            <ReservationSummary />
          </RequireAuth>
        }
      />

      {/* Hodnocení sportoviště (sportovec) – výpis hodnocení s průměrem.
          Stojí nad detailem sportoviště, ať ho delší cesta nepřebije. */}
      <Route
        path="/sportoviste/:sportsGroundId/hodnoceni"
        element={
          <RequireAuth>
            <SportsGroundRatings />
          </RequireAuth>
        }
      />

      {/* Detail sportoviště (sportovec) – adresa /sportoviste/<uuid>?datum=2026-11-03.
          Má horní lištu sportovce, ne boční panel provozovatele. */}
      <Route
        path="/sportoviste/:sportsGroundId"
        element={
          <RequireAuth>
            <AthleteSportsGroundDetail />
          </RequireAuth>
        }
      />

      {/* Moje rezervace (sportovec). Obrazovka existovala, ale cesta k ní
          chyběla – odkaz v horní liště i po vytvoření rezervace končil na
          nenalezené stránce. Hodnocení se na ni vrací, proto je tady. */}
      <Route
        path="/moje-rezervace"
        element={
          <RequireAuth>
            <MyReservations />
          </RequireAuth>
        }
      />

      {/* Hodnocení sportoviště (sportovec) – adresa nese rezervaci, která se
          hodnotí: /moje-rezervace/<uuid>/hodnoceni. Chodí se sem z historie
          rezervací, hlavičku má jako ostatní obrazovky sportovce. */}
      <Route
        path="/moje-rezervace/:reservationId/hodnoceni"
        element={
          <RequireAuth>
            <RateReservation />
          </RequireAuth>
        }
      />

      <Route
        path="/muj-profil"
        element={
          <RequireAuth>
            <AthleteProfile />
          </RequireAuth>
        }
      />

      {/* Zbytek aplikace (správa areálů) je jen pro přihlášené */}
      <Route
        path="*"
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      />
    </Routes>
  );
}

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <Root />
  </BrowserRouter>,
);
