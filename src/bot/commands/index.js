import serverinfo from "./serverinfo.js";
import joinorder from "./joinorder.js";
import save from "./save.js";
import savednotes from "./savednotes.js";
import clear from "./clear.js";
import punishments from "./punishments.js";
import tempvoice from "./tempvoice.js";
import staff from "./staff.js";
import honeypotban from "./honeypotban.js";
import honeypotkick from "./honeypotkick.js";
import exithoneypot from "./exithoneypot.js";
import nickapply from "./nickapply.js";
import nickrandom from "./nickrandom.js";
import nickinit from "./nickinit.js";
import { boostOn, boostOff } from "./boost.js";
import profile from "./profile.js";
import exchange from "./exchange.js";
import clone from "./clone.js";
import categoryDelete from "./categoryDelete.js";
import { emojiSteal, emojiList, emojiDelete, emojiEnlarge, emojiAdd } from "./emoji.js";
import { soundboardSteal, soundboardList, soundboardDelete } from "./soundboard.js";
import shop, { balanceCommand, adminGrantCommand } from "./shop.js";
import birthday from "./birthday.js";
import partnermsg from "./partnermsg.js";
import { accountSettings, account } from "./account.js";
import { securout, securin } from "./securityChannel.js";
import roleAllNow from "./roleAllNow.js";
import roleAssignmentChannel from "./roleAssignmentChannel.js";
import webhookCreate from "./webhookCreate.js";
import stickerAdd from "./sticker.js";
import purchaseLog from "./purchaseLog.js";
import tts from "./tts.js";
import { musicPanel } from "./music.js";

export const commandList = [
  serverinfo,
  joinorder,
  save,
  savednotes,
  clear,
  punishments,
  tempvoice,
  staff,
  honeypotban,
  honeypotkick,
  exithoneypot,
  nickapply,
  nickrandom,
  nickinit,
  boostOn,
  boostOff,
  profile,
  exchange,
  clone,
  categoryDelete,
  emojiSteal,
  emojiList,
  emojiDelete,
  emojiEnlarge,
  emojiAdd,
  stickerAdd,
  roleAllNow,
  roleAssignmentChannel,
  webhookCreate,
  purchaseLog,
  tts,
  musicPanel,
  soundboardSteal,
  soundboardList,
  soundboardDelete,
  shop,
  balanceCommand,
  adminGrantCommand,
  birthday,
  partnermsg,
  accountSettings,
  account,
  securout,
  securin
];

export const commandMap = new Map(commandList.map((command) => [command.data.name, command]));
