import React from 'react';

import AthleteTopBar from '../../components/athlete/AthleteTopBar';
import ProfileForm from '../../components/profile/ProfileForm';
import CurrentUserProvider, { useCurrentUser } from '../../providers/CurrentUserProvider';
import '../../styles/search.css';

function AthleteProfileContent() {
  const { setUser } = useCurrentUser();

  return (
    <div className="search-page">
      <AthleteTopBar active="profil" />
      <main className="search-content profile-content">
        <ProfileForm onSaved={setUser} />
      </main>
    </div>
  );
}

export default function AthleteProfile() {
  return (
    <CurrentUserProvider>
      <AthleteProfileContent />
    </CurrentUserProvider>
  );
}
