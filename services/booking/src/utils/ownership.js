import sportsGroundDao from "../dao/sports-ground-dao.js";
import venueDao from "../dao/venue-dao.js";

async function getOwnedSportsGround(sportsGroundId, { userId, role }) {
  const sportsGround = await sportsGroundDao.get(sportsGroundId, { userId, role });
  if (!sportsGround) return null;

  const operatorId =
    sportsGround.venue?.operatorId ??
    (await venueDao.get(sportsGround.venueId, { userId, role }))?.operatorId;

  if (operatorId !== userId) return null;
  return sportsGround;
}

export { getOwnedSportsGround };
