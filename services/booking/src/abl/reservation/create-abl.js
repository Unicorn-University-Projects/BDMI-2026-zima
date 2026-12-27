import crypto from "node:crypto";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import reservationDao, { SlotTakenError, normalizeStartTimeList } from "../../dao/reservation-dao.js";
import sportsGroundDao from "../../dao/sports-ground-dao.js";
import audit from "../../utils/audit-client.js";
import {
  addOneHour,
  dayOfWeekFromDate,
  isSlotInPast,
  isValidPragueLocalDateTime,
  isWithinOpeningHours,
  resolveSlotPrice,
} from "../../utils/slot.js";
import { invalidDtoIn, normalizeText, trimDtoIn } from "../../utils/validation.js";

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

const TIME_PATTERN = "^([01]\\d|2[0-3]):00$";

const schema = {
  type: "object",
  properties: {
    sportsGroundId: { type: "string", format: "uuid" },
    date: { type: "string", format: "date" },
    startTime: { type: "string", pattern: TIME_PATTERN },
    startTimeList: {
      type: "array",
      minItems: 1,
      items: { type: "string", pattern: TIME_PATTERN },
    },
    note: { type: "string", maxLength: 200 },
  },
  required: ["sportsGroundId", "date"],
  additionalProperties: true,
};

const validate = ajv.compile(schema);

function slotUnavailableError({ sportsGroundId, date, startTime }) {
  return {
    code: "reservation/create/slotUnavailable",
    message: "Tento termín už není volný.",
    params: { sportsGroundId, date, startTime },
  };
}

function resolveStartTimeList(dtoIn) {
  if (Array.isArray(dtoIn.startTimeList) && dtoIn.startTimeList.length > 0) {
    return normalizeStartTimeList(dtoIn.startTimeList);
  }
  if (dtoIn.startTime) return normalizeStartTimeList([dtoIn.startTime]);
  return [];
}

async function createAbl(req, res) {
  try {
    const athleteId = req.get("X-User-Id");
    if (!athleteId) {
      return res.status(401).json({
        code: "user/unauthenticated",
        message: "Uživatel není přihlášený.",
        params: {},
      });
    }

    const role = req.get("X-User-Role");
    if (role !== "athlete") {
      return res.status(403).json({
        code: "user/forbidden",
        message: "Akce je dostupná pouze pro sportovce.",
        params: { role },
      });
    }

    const dtoIn = trimDtoIn(req.body ?? {});
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn(validate.errors));
    }

    const startTimeList = resolveStartTimeList(dtoIn);
    if (startTimeList.length === 0) {
      return res.status(400).json({
        code: "reservation/invalidDtoIn",
        message: "Vstupní data nejsou validní.",
        params: { invalidFields: ["startTime"] },
      });
    }

    if (
      Array.isArray(dtoIn.startTimeList) &&
      dtoIn.startTimeList.length !== new Set(dtoIn.startTimeList).size
    ) {
      return res.status(400).json({
        code: "reservation/invalidDtoIn",
        message: "Seznam časů obsahuje duplicitní sloty.",
        params: { invalidFields: ["startTimeList"] },
      });
    }

    const unsupportedKeyList = Object.keys(dtoIn).filter((key) => !(key in schema.properties));
    const note =
      dtoIn.note == null || dtoIn.note === "" ? null : normalizeText(dtoIn.note);
    if (note != null && note.length > 200) {
      return res.status(400).json({
        code: "reservation/invalidDtoIn",
        message: "Vstupní data nejsou validní.",
        params: { invalidFields: ["note"] },
      });
    }

    const sportsGround = await sportsGroundDao.get(dtoIn.sportsGroundId, {
      userId: athleteId,
      role,
    });
    if (
      !sportsGround ||
      sportsGround.status !== "active" ||
      !sportsGround.priceList ||
      !Array.isArray(sportsGround.openingHours) ||
      sportsGround.openingHours.length === 0
    ) {
      return res.status(404).json({
        code: "reservation/create/sportsGroundNotAvailable",
        message: "Sportoviště neexistuje nebo není aktivní.",
        params: { sportsGroundId: dtoIn.sportsGroundId },
      });
    }

    const dayOfWeek = dayOfWeekFromDate(dtoIn.date);
    const dayHours = sportsGround.openingHours.find(
      (day) => Number(day.dayOfWeek) === dayOfWeek,
    );

    const slotList = [];
    let anyPeak = false;
    for (const startTime of startTimeList) {
      if (!isValidPragueLocalDateTime(dtoIn.date, startTime)) {
        return res.status(400).json({
          code: "reservation/create/invalidLocalTime",
          message: "Zvolený čas v tento den neexistuje z důvodu změny času.",
          params: { date: dtoIn.date, startTime },
        });
      }

      if (isSlotInPast(dtoIn.date, startTime)) {
        return res.status(400).json({
          code: "reservation/create/slotInPast",
          message: "Nelze rezervovat termín v minulosti.",
          params: { date: dtoIn.date, startTime },
        });
      }

      if (!isWithinOpeningHours(dayHours, startTime)) {
        return res.status(400).json({
          code: "reservation/create/outsideOpeningHours",
          message: "Zvolený termín je mimo otevírací dobu sportoviště.",
          params: { date: dtoIn.date, startTime, dayOfWeek },
        });
      }

      const existing = await reservationDao.getActiveBySlot(
        dtoIn.sportsGroundId,
        dtoIn.date,
        startTime,
      );
      if (existing) {
        return res.status(409).json(
          slotUnavailableError({
            sportsGroundId: dtoIn.sportsGroundId,
            date: dtoIn.date,
            startTime,
          }),
        );
      }

      const { price, isPeak } = resolveSlotPrice(
        sportsGround.priceList,
        dayOfWeek,
        startTime,
      );
      if (isPeak) anyPeak = true;
      slotList.push({ startTime, price, isPeak });
    }

    const totalPrice = slotList.reduce((sum, slot) => sum + slot.price, 0);
    const reservation = await reservationDao.create({
      id: crypto.randomUUID(),
      sportsGroundId: dtoIn.sportsGroundId,
      athleteId,
      date: dtoIn.date,
      startTime: slotList[0].startTime,
      startTimeList: slotList.map((slot) => slot.startTime),
      slotList: slotList.map(({ startTime, price }) => ({ startTime, price })),
      price: totalPrice,
      note,
    });

    await audit.record({
      entityType: "reservation",
      entityId: reservation.id,
      action: "create",
      userId: athleteId,
      changes: {
        sportsGroundId: reservation.sportsGroundId,
        date: reservation.date,
        startTime: reservation.startTime,
        startTimeList: reservation.startTimeList,
        price: reservation.price,
      },
    });

    const dtoOut = {
      reservation: {
        ...reservation,
        endTime: addOneHour(reservation.startTimeList[reservation.startTimeList.length - 1]),
        isPeak: anyPeak,
        slotList: reservation.slotList.map((slot) => ({
          ...slot,
          isPeak: slotList.find((item) => item.startTime === slot.startTime)?.isPeak ?? false,
        })),
      },
    };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [
        {
          code: "reservation/create/unsupportedKeys",
          message: "Vstup obsahuje nepodporované klíče.",
          params: { unsupportedKeyList },
        },
      ];
    }
    return res.status(201).json(dtoOut);
  } catch (e) {
    if (e instanceof SlotTakenError) {
      return res.status(409).json(slotUnavailableError(e.slot));
    }
    console.error(e);
    return res.status(500).json({
      code: "reservation/create/failed",
      message: "Vytvoření rezervace se nezdařilo.",
      params: {},
    });
  }
}

export default createAbl;
