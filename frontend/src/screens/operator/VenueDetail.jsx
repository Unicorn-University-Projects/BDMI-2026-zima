import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import Icon from '../../components/Icons';
import BackLink from '../../components/common/BackLink';
import AddSportsGroundDialog from '../../components/sportsGround/AddSportsGroundDialog';
import SportsGroundList from '../../components/sportsGround/SportsGroundList';
import { getMe } from '../../calls/auth';
import {
  createSportsGround,
  deleteVenue,
  getVenue,
  listSportsGrounds
} from '../../calls/venues';

export default function VenueDetail() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [venue, setVenue] = useState(null);
  const [sportsGrounds, setSportsGrounds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showDialog, setShowDialog] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const isCreated = location.state?.created === true;

  // Smazaný areál nelze zobrazit, proto se po úspěchu odchází na seznam.
  // Backend areál s existujícími sportovišti odmítne smazat a chybu vrátí.
  async function handleDelete() {
    const confirmed = window.confirm(
      `Opravdu chcete odstranit areál "${venue.name}"?`
    );
    if (!confirmed) return;

    setDeleting(true);
    try {
      await deleteVenue(id);
      navigate('/arealy', { replace: true });
    } catch (e) {
      window.alert(e.message || 'Areál se nepodařilo odstranit.');
      setDeleting(false);
    }
  }

  async function load() {
    const [item, me] = await Promise.all([getVenue(id), getMe()]);

    // NP-03: cizí areál se nezobrazuje, i když ho backend vrátit umí.
    // Když by některý údaj chyběl, kontrola se nepoužije – o oprávnění
    // stejně rozhoduje backend, tohle je jen to, co nemá chodit na obrazovku.
    if (item.operatorId && me?.id && item.operatorId !== me.id) {
      setForbidden(true);
      setVenue(null);
      setError('');
      return;
    }

    // Seznam sportovišť až po kontrole – u cizího areálu ho není proč načítat.
    const grounds = await listSportsGrounds(id);
    setVenue(item);
    setSportsGrounds(grounds);
    setForbidden(false);
    setError('');
  }

  useEffect(() => {
    let cancelled = false;

    async function run() {
      try {
        await load();
      } catch (e) {
        if (!cancelled) {
          setError(e.message || 'Detail areálu se nepodařilo načíst.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Vazba na areál je tady: venueId bere detail z adresy, formulář ho neřeší.
  async function createAndReload(values) {
    await createSportsGround({ venueId: id, ...values });
    await load();
    setJustSaved(true);
  }

  async function handleCreateSportsGround(values) {
    await createAndReload(values);
    setShowDialog(false);
  }

  if (loading) {
    return (
      <div className="venue-detail-page">
        <p>Načítám areál…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="venue-detail-page">
        <h1>Chyba</h1>
        <div className="venue-submit-error" role="alert">
          {error}
        </div>
        <BackLink to="/arealy" className="back">
          <Icon name="arrow" size={17} />
          Zpět
        </BackLink>
      </div>
    );
  }

  if (forbidden) {
    return (
      <div className="venue-detail-page">
        <h1>Areál nebyl nalezen</h1>
        <p>Tento areál patří jinému provozovateli.</p>

        <BackLink to="/arealy" className="back">
          <Icon name="arrow" size={17} />
          Zpět
        </BackLink>
      </div>
    );
  }

  if (!venue) {
    return (
      <div className="venue-detail-page">
        <h1>Areál nebyl nalezen</h1>

        <BackLink to="/arealy" className="back">
          <Icon name="arrow" size={17} />
          Zpět
        </BackLink>
      </div>
    );
  }

  const address = [
    [venue.street, venue.streetNumber].filter(Boolean).join(' '),
    venue.city
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="venue-detail-page">
      <BackLink to="/arealy" className="venue-detail-back">
        <Icon name="arrow" size={16} />
        Zpět
      </BackLink>

      <div className="venue-detail-header">
        <div className="venue-detail-heading">
          <h1>{venue.name}</h1>

          <div className="venue-detail-contact">
            <span>
              <Icon name="pin" size={15} />
              {address}
            </span>

            {venue.phoneNumber && (
              <span>
                <Icon name="phone" size={15} />
                {venue.phoneNumber}
              </span>
            )}

            {venue.emailAddress && (
              <span>
                <Icon name="mail" size={15} />
                {venue.emailAddress}
              </span>
            )}
          </div>
        </div>

        <div className="venue-detail-actions">
          <Link to={`/arealy/${id}/upravit`} className="venue-detail-edit">
            <Icon name="edit" size={17} />
            Upravit areál
          </Link>

          <button
            type="button"
            className="venue-detail-delete"
            onClick={handleDelete}
            disabled={deleting}
          >
            <Icon name="trash" size={17} />
            {deleting ? 'Odstraňuji…' : 'Odstranit areál'}
          </button>
        </div>
      </div>

      {justSaved ? (
        <div className="sg-alert" role="status">
          <Icon name="info" size={20} />

          <div>
            <strong>Sportoviště uložena</strong>
            <p>
              Nastav jim otevírací dobu a ceník – teprve pak je sportovci
              uvidí ve vyhledávání.
            </p>
          </div>
        </div>
      ) : (
        isCreated && (
          <div className="venue-created-success" role="status">
            <Icon name="check" size={20} />

            <div>
              <strong>Areál je vytvořený</strong>
              <p>
                Teď přidej sportoviště, která chceš
                nabízet k rezervaci.
              </p>
            </div>
          </div>
        )
      )}

      <section className="venue-sports-section">
        <div className="venue-sports-header">
          <h2>Sportoviště ({sportsGrounds.length})</h2>

          <button
            type="button"
            className="venue-add-sport"
            onClick={() => setShowDialog(true)}
          >
            <Icon name="plus" size={18} />
            Přidat sportoviště
          </button>
        </div>

        {showDialog && (
          <AddSportsGroundDialog
            venueName={venue.name}
            onCreate={handleCreateSportsGround}
            onCreateAndNext={createAndReload}
            onClose={() => setShowDialog(false)}
          />
        )}

        {sportsGrounds.length === 0 ? (
          <div className="venue-sports-empty">
            <div className="venue-sports-empty-icon">
              <Icon name="grid" size={30} />
            </div>

            <h3>Zatím tu není žádné sportoviště</h3>

            <p>
              Přidej kurty, hřiště nebo haly. Pak jim
              nastavíš otevírací dobu a ceník.
            </p>
          </div>
        ) : (
          <SportsGroundList venueId={id} sportsGrounds={sportsGrounds} />
        )}
      </section>
    </div>
  );
}
