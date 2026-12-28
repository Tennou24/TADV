import { PhoneChoice, TimeSlot, Weather } from '../types/lifeSim';

export type PhonePingCategory = 'tier_up' | 'invite' | 'birthday' | 'casual' | 'weather' | 'weekend' | 'system';

export interface PhonePingTemplate {
  id: string;
  entityId: string;
  category: PhonePingCategory;
  /** Optional minimum bond tier required for NPC pings (default 1). */
  minTier?: number;
  /** Require the player to have met this NPC first (default true for NPC pings). */
  requireMet?: boolean;
  /** Trigger only on specific weather (e.g. 'rainy'). */
  weather?: Weather;
  /** Trigger only on Sat/Sun. */
  weekendOnly?: boolean;
  /** Trigger only on a specific slot. */
  slot?: TimeSlot;
  /** Trigger only on Sunday rent day. */
  sundayOnly?: boolean;
  /** Trigger only when the NPC's birthday matches today. */
  birthdayOnly?: boolean;
  /** Trigger only on this exact day (useful for welcome alert). */
  exactDay?: number;
  text: string;
  choices?: PhoneChoice[];
}

export const SYSTEM_TOWN_ID = 'system_town';

export const HARBORLIGHT_PHONE_PINGS: PhonePingTemplate[] = [
  // System town alerts (do not count against the <=2 NPC pings/day cap)
  {
    id: 'sys_welcome_day1',
    entityId: SYSTEM_TOWN_ID,
    category: 'system',
    requireMet: false,
    exactDay: 1,
    text: 'Harborlight Town Notice: Welcome to Boardwalk Studio! Walking around town and answering texts cost 0 time slots. Sunday night rent reminders appear here.',
  },
  // Mika Sato (Beacon Roast Cafe)
  {
    id: 'mika_tier1_hi',
    entityId: 'sol_mika',
    category: 'tier_up',
    minTier: 1,
    text: 'Hey! Saved your number in case I burn the afternoon batch and need an honest taste-tester. What roast are you leaning toward lately?',
    choices: [
      {
        id: 'mika_t1_dark',
        label: 'Dark roast, always',
        npcFollowUp: 'Respect. I’ll keep a fresh pour warm next time you swing by Beacon Roast.',
        effects: [
          { type: 'bond', delta: 15 },
          { type: 'reveal_hint', field: 'lovedTag', value: 'coffee' },
        ],
      },
      {
        id: 'mika_t1_sweet',
        label: 'Something sweet & oat-milk',
        npcFollowUp: 'Ooh, sweet tooth. Good to know — pastries go fast before noon, so claim one early.',
        effects: [
          { type: 'bond', delta: 12 },
          { type: 'mood', delta: 5 },
          { type: 'reveal_hint', field: 'likedTag', value: 'sweet' },
        ],
      },
    ],
  },
  {
    id: 'mika_rainy_checkin',
    entityId: 'sol_mika',
    category: 'weather',
    minTier: 1,
    weather: 'rainy',
    text: 'Bay rain is tapping sideways against the cafe windows today. Half the town slowed right down — staying dry?',
    choices: [
      {
        id: 'mika_rain_cozy',
        label: 'Enjoying the rain sound',
        npcFollowUp: 'Right? Best kind of harbor weather if you’ve got a warm mug nearby.',
        effects: [
          { type: 'bond', delta: 12 },
          { type: 'mood', delta: 6 },
        ],
      },
      {
        id: 'mika_rain_drop',
        label: 'Might stop by Beacon Roast',
        npcFollowUp: 'I’ll hold the corner booth by the window.',
        effects: [{ type: 'bond', delta: 15 }],
      },
    ],
  },
  {
    id: 'mika_tier2_invite',
    entityId: 'sol_mika',
    category: 'invite',
    minTier: 2,
    text: 'Closing shift wraps early tomorrow evening. Want to grab air at Sunset Pier when the string lights flick on?',
    choices: [
      {
        id: 'mika_inv_yes',
        label: 'Count me in!',
        npcFollowUp: 'Deal. Tomorrow Evening at Sunset Pier — don’t forget a jacket, wind picks up.',
        effects: [
          { type: 'bond', delta: 15 },
          { type: 'schedule_invite', venueNodeId: 'hl_pier', dayOffset: 1, slot: 'evening', kind: 'hangout' },
          { type: 'reveal_hint', field: 'favoriteDateSpot', value: 'hl_pier' },
        ],
      },
      {
        id: 'mika_inv_raincheck',
        label: 'Rain check this week?',
        npcFollowUp: 'No stress at all! Catch me at the counter whenever you’re free.',
        effects: [{ type: 'bond', delta: 10 }],
      },
    ],
  },
  {
    id: 'mika_casual_music',
    entityId: 'sol_mika',
    category: 'casual',
    minTier: 1,
    text: 'Someone slipped an old acoustic tape into the cafe stereo today and now I can’t get the chorus out of my head.',
    choices: [
      {
        id: 'mika_mus_share',
        label: 'Send me the track name!',
        npcFollowUp: 'I’ll jot it on a napkin for you. Saltwind’s vinyl crate usually hides stuff like this.',
        effects: [
          { type: 'bond', delta: 12 },
          { type: 'reveal_hint', field: 'lovedTag', value: 'music' },
        ],
      },
      {
        id: 'mika_mus_laugh',
        label: 'Earworms hit hard',
        npcFollowUp: 'Tell me about it — customers caught me humming while steaming milk.',
        effects: [{ type: 'bond', delta: 10 }, { type: 'mood', delta: 4 }],
      },
    ],
  },
  // Ren Takahashi (Saltwind Bookstore)
  {
    id: 'ren_tier1_hi',
    entityId: 'sol_ren',
    category: 'tier_up',
    minTier: 1,
    text: 'Ren, from Saltwind. I set aside a quiet catalog list in case you ever want book recommendations.',
    choices: [
      {
        id: 'ren_t1_thanks',
        label: 'Would love a recommendation',
        npcFollowUp: 'Good. I’ll keep an eye out for essays and anything with good tea-table pacing.',
        effects: [
          { type: 'bond', delta: 15 },
          { type: 'reveal_hint', field: 'lovedTag', value: 'book' },
        ],
      },
      {
        id: 'ren_t1_tea',
        label: 'Bring tea next time?',
        npcFollowUp: 'Oat matcha or roasted green tea works well enough during late shelving.',
        effects: [
          { type: 'bond', delta: 14 },
          { type: 'reveal_hint', field: 'lovedTag', value: 'tea' },
        ],
      },
    ],
  },
  {
    id: 'ren_rainy_quiet',
    entityId: 'sol_ren',
    category: 'weather',
    minTier: 1,
    weather: 'rainy',
    text: 'Rain makes the library skylight echo gently. Decent day to read something unhurried.',
    choices: [
      {
        id: 'ren_rain_agree',
        label: 'Best reading weather',
        npcFollowUp: 'Agreed. There’s a dry seat by the north stacks if you wander over.',
        effects: [{ type: 'bond', delta: 15 }, { type: 'mood', delta: 5 }],
      },
      {
        id: 'ren_rain_nap',
        label: 'More of a nap day for me',
        npcFollowUp: 'Also reasonable. Take care of your energy.',
        effects: [{ type: 'bond', delta: 10 }],
      },
    ],
  },
  {
    id: 'ren_tier2_invite',
    entityId: 'sol_ren',
    category: 'invite',
    minTier: 2,
    text: 'A box of old harbor maps arrived at Harborlight Library. If you have a spare slot tomorrow afternoon, care to look through them?',
    choices: [
      {
        id: 'ren_inv_yes',
        label: 'Sounds great, see you there',
        npcFollowUp: 'Afternoon at Harborlight Library, then. I’ll bring spare pencils.',
        effects: [
          { type: 'bond', delta: 16 },
          { type: 'schedule_invite', venueNodeId: 'hl_library', dayOffset: 1, slot: 'afternoon', kind: 'hangout' },
          { type: 'reveal_hint', field: 'favoriteDateSpot', value: 'hl_library' },
        ],
      },
      {
        id: 'ren_inv_later',
        label: 'Busy tomorrow, maybe next time',
        npcFollowUp: 'Understood. The archive box isn’t going anywhere.',
        effects: [{ type: 'bond', delta: 10 }],
      },
    ],
  },
  {
    id: 'ren_casual_shelf',
    entityId: 'sol_ren',
    category: 'casual',
    minTier: 1,
    text: 'Found a pressed bookmark from 1998 tucked inside a paperback today. Nobody ever remembers what they leave behind.',
    choices: [
      {
        id: 'ren_sh_sweet',
        label: 'That feels oddly warm',
        npcFollowUp: 'Yeah. Small traces of quiet routines.',
        effects: [{ type: 'bond', delta: 12 }, { type: 'mood', delta: 4 }],
      },
      {
        id: 'ren_sh_note',
        label: 'Keep it on display?',
        npcFollowUp: 'Maybe inside the cedar counter drawer.',
        effects: [{ type: 'bond', delta: 10 }],
      },
    ],
  },
  // Noa Lind (Tidepool Park)
  {
    id: 'noa_tier1_hi',
    entityId: 'sol_noa',
    category: 'tier_up',
    minTier: 1,
    text: 'Hi! Noa from Tidepool Park. Just tested the sea-lavender beds — low tide looked bright today.',
    choices: [
      {
        id: 'noa_t1_plants',
        label: 'Tell me about the lavender!',
        npcFollowUp: 'It presses wonderfully into bookmarks and craft paper once dried. I’ll save a sprig sometime.',
        effects: [
          { type: 'bond', delta: 15 },
          { type: 'reveal_hint', field: 'lovedTag', value: 'botanical' },
        ],
      },
      {
        id: 'noa_t1_walk',
        label: 'Love the park breezes',
        npcFollowUp: 'Best spot in town for clearing your head after a packed morning.',
        effects: [{ type: 'bond', delta: 12 }, { type: 'mood', delta: 5 }],
      },
    ],
  },
  {
    id: 'noa_weekend_tide',
    entityId: 'sol_noa',
    category: 'weekend',
    minTier: 1,
    weekendOnly: true,
    text: 'Weekend morning air down by the tidepools is super crisp today. No rush if you’re sleeping in!',
    choices: [
      {
        id: 'noa_wk_go',
        label: 'On my way soon',
        npcFollowUp: 'Awesome — I’ll be near the lower stone steps checking the anemones.',
        effects: [{ type: 'bond', delta: 14 }, { type: 'mood', delta: 5 }],
      },
      {
        id: 'noa_wk_rest',
        label: 'Taking it slow today',
        npcFollowUp: 'Slow weekends are the best kind. Catch you around!',
        effects: [{ type: 'bond', delta: 10 }],
      },
    ],
  },
  {
    id: 'noa_tier2_invite',
    entityId: 'sol_noa',
    category: 'invite',
    minTier: 2,
    text: 'Want to check the sunset tidepools together tomorrow afternoon? Bring snacks if you feel like it.',
    choices: [
      {
        id: 'noa_inv_yes',
        label: 'Yes, let’s hang out!',
        npcFollowUp: 'Yay! Tomorrow Afternoon at Tidepool Park. I’ll bring my field notebook.',
        effects: [
          { type: 'bond', delta: 16 },
          { type: 'schedule_invite', venueNodeId: 'hl_park', dayOffset: 1, slot: 'afternoon', kind: 'hangout' },
          { type: 'reveal_hint', field: 'favoriteDateSpot', value: 'hl_park' },
        ],
      },
      {
        id: 'noa_inv_pass',
        label: 'Rain check this time',
        npcFollowUp: 'No problem at all — the tide comes back twice a day!',
        effects: [{ type: 'bond', delta: 10 }],
      },
    ],
  },
  // Devon Reyes (Seawall Gym)
  {
    id: 'devon_tier1_hi',
    entityId: 'sol_devon',
    category: 'tier_up',
    minTier: 1,
    text: 'Hey, Devon from Seawall Gym. Shooting you a quick ping so you don’t lose track of your own rest days.',
    choices: [
      {
        id: 'devon_t1_train',
        label: 'Ready to stay active',
        npcFollowUp: 'Love the energy! Stop by the track or pool whenever you want a solid warmup.',
        effects: [
          { type: 'bond', delta: 15 },
          { type: 'reveal_hint', field: 'lovedTag', value: 'fitness' },
        ],
      },
      {
        id: 'devon_t1_music',
        label: 'Still playing guitar at night?',
        npcFollowUp: 'Every evening I can sneak away to the pier. Come listen sometime.',
        effects: [
          { type: 'bond', delta: 14 },
          { type: 'reveal_hint', field: 'lovedTag', value: 'music' },
        ],
      },
    ],
  },
  {
    id: 'devon_weekend_pier',
    entityId: 'sol_devon',
    category: 'weekend',
    minTier: 1,
    weekendOnly: true,
    text: 'Weekend lap swim just cleared out early. Good vibes all down the seawall today.',
    choices: [
      {
        id: 'devon_wk_hi',
        label: 'Sounds refreshing',
        npcFollowUp: 'Can’t beat salt air and a stretch in the sun.',
        effects: [{ type: 'bond', delta: 12 }, { type: 'mood', delta: 5 }],
      },
      {
        id: 'devon_wk_bento',
        label: 'Time for a protein bento',
        npcFollowUp: 'Now you’re speaking my language!',
        effects: [
          { type: 'bond', delta: 14 },
          { type: 'reveal_hint', field: 'likedTag', value: 'savory' },
        ],
      },
    ],
  },
  {
    id: 'devon_tier2_invite',
    entityId: 'sol_devon',
    category: 'invite',
    minTier: 2,
    text: 'Thinking of bringing the acoustic down to Sunset Pier tomorrow evening. Free to hang out and catch the light?',
    choices: [
      {
        id: 'devon_inv_yes',
        label: 'Definitely in!',
        npcFollowUp: 'Sweet — tomorrow Evening at Sunset Pier. Save me a critique on the new chord progression.',
        effects: [
          { type: 'bond', delta: 16 },
          { type: 'schedule_invite', venueNodeId: 'hl_pier', dayOffset: 1, slot: 'evening', kind: 'hangout' },
          { type: 'reveal_hint', field: 'favoriteDateSpot', value: 'hl_pier' },
        ],
      },
      {
        id: 'devon_inv_pass',
        label: 'Have to skip tomorrow',
        npcFollowUp: 'All good, pace matters. Catch you on the boardwalk soon.',
        effects: [{ type: 'bond', delta: 10 }],
      },
    ],
  },
];
