/**
 * Channels Spectax pulls from (public YouTube RSS, no API key).
 * Add any channel: its UC… id is in the channel page source ("channelId").
 * tags seed the For You algorithm's tag affinity.
 */
export const YOUTUBE_CHANNELS = [
  // Entertainment & challenges
  ['MrBeast', 'UCX6OQ3DkcsbYNE6H8uQQuVA', ['challenge', 'entertainment']],
  ['Dude Perfect', 'UCRijo3ddMTht_IHyNSNXpNQ', ['sports', 'trickshots']],
  ['Ryan Trahan', 'UCnmGIkw-KdI0W5siakKPKog', ['challenge', 'vlog']],
  ['Sidemen', 'UCDogdKl7t7NHzQ95aEwkdMw', ['comedy', 'entertainment']],
  ['IShowSpeed', 'UCWsDFcIhY2DBi3GB5uykGXA', ['entertainment', 'sports']],
  ['Zach King', 'UCq8DICunczvLuJJq414110A', ['magic', 'illusion', 'creative']],
  ['Daily Dose Of Internet', 'UCdC0An4ZPNr_YiFiYoVbwaw', ['viral', 'animals']],
  ['Good Mythical Morning', 'UC4PooiX37Pld1T8J5SYT-SQ', ['comedy', 'food']],
  ['PewDiePie', 'UC-lHJZR3Gqxm24_Vd_AJ5Yw', ['comedy', 'gaming']],
  ['Saturday Night Live', 'UCqFzWxSCi39LnW1JKFR3efg', ['comedy', 'sketch']],
  ['The Tonight Show', 'UC8-Th83bH_thdKZDJCrn88g', ['comedy', 'talkshow']],
  ['Jimmy Kimmel Live', 'UCa6vGFO9ty8v5KZJXQxdhaw', ['comedy', 'talkshow']],
  ['Smosh', 'UCY30JRSgfhYXA6i6xX1erWg', ['comedy', 'sketch']],
  ['Jubilee', 'UCJjSDX-jUChzOEyok9XYRJQ', ['social', 'debate']],
  ['Yes Theory', 'UCvK4bOhULCpmLabd2pDMtnA', ['travel', 'adventure']],
  // Science, space & learning
  ['Mark Rober', 'UCY1kMZp36IQSyNx_9h4mpCg', ['science', 'engineering']],
  ['Veritasium', 'UCHnyfMqiRRG1u-2MsSQLbXA', ['science', 'education']],
  ['Kurzgesagt', 'UCsXVk37bltHxD1rDPwtNM8Q', ['science', 'animation']],
  ['3Blue1Brown', 'UCYO_jab_esuFRV4b17AJtAw', ['math', 'education']],
  ['Vsauce', 'UC6nSFpj9HTCZ5t-N3Rm3-HA', ['science', 'education']],
  ['SmarterEveryDay', 'UC6107grRI4m0o2-emgoDnAA', ['science', 'engineering']],
  ['Tom Scott', 'UCBa659QWEk1AI4Tg--mrJ2A', ['education', 'history']],
  ['TED', 'UCAuUUnT6oDeKwE6v1NGQxug', ['talks', 'ideas']],
  ['NASA', 'UCLA_DiR1FfKNvjuUpBHmylQ', ['space', 'science']],
  ['SpaceX', 'UCtI0Hodo5o5dUb67FeUjDeA', ['space', 'rockets']],
  ['National Geographic', 'UCpVm7bg6pXKo1Pr6k5kxG9A', ['nature', 'animals']],
  ['BBC Earth', 'UCwmZiChSryoWQCZMIQezgTg', ['nature', 'animals']],
  ['Doctor Mike', 'UC0QHWhjbe5fGJEPz3sVb6nw', ['health', 'science']],
  // Tech
  ['Marques Brownlee', 'UCBJycsmduvYEL83R_U4JriQ', ['tech', 'gadgets']],
  ['Linus Tech Tips', 'UCXuqSBlHAE6Xw-yeJA0Tunw', ['tech', 'pc']],
  ['Fireship', 'UCsBjURrPoezykLs9EqgamOA', ['coding', 'tech']],
  ['Unbox Therapy', 'UCsTcErHg8oDvUnTzoqsYeNw', ['tech', 'gadgets']],
  // Food
  ['Babish Culinary Universe', 'UCJHA_jMfCvEnv-3kRjTCQXw', ['food', 'cooking']],
  ['Joshua Weissman', 'UChBEbMKI1eCcejTtmI32UEw', ['food', 'cooking']],
  ['Nick DiGiovanni', 'UCMyOj6fhvKFMjxUCp3b_3gA', ['food', 'cooking']],
  ['Gordon Ramsay', 'UCIEv3lZ_tNXHzL3ox-_uUGQ', ['food', 'cooking']],
  // Sports
  ['NBA', 'UCWJ2lWNubArHWmf3FIHbfcQ', ['basketball', 'sports']],
  ['Formula 1', 'UCB_qr75-ydFVKSF9Dmo6izg', ['f1', 'racing', 'sports']],
  ['ESPN', 'UCiWLfSweyRNmLpgEHekhoAg', ['sports']],
  // Gaming
  ['Markiplier', 'UC7_YxT-KID8kRbqZo7MyscQ', ['gaming', 'comedy']],
  ['jacksepticeye', 'UCYzPXprvl5Y-Sf0g4vX-m6g', ['gaming', 'comedy']],
  ['Dream', 'UCTkXRDQl0luXxVQrRQvWS6w', ['minecraft', 'gaming']],
  // Animals, film & creative
  ['The Dodo', 'UCINb0wqPz-A0dV9nARjJlOQ', ['animals', 'pets']],
  ['Corridor Crew', 'UCSpFnDQr88xCZ80N-X7t0nQ', ['vfx', 'film']],
  ['Peter McKinnon', 'UC3DkFux8Iv-aYnTRWzwaiBA', ['photography', 'creative']],
  ['COLORS', 'UC2Qw1dzXDBAZPwS7zm37g8g', ['music', 'live']],
];

/** Twitch channels for the Grid (live when they're streaming, offline card otherwise). */
export const TWITCH_CHANNELS = [
  ['monstercat', 'Monstercat — 24/7 music', ['music', 'electronic', 'live']],
  ['nasa', 'NASA — live from space', ['space', 'science', 'live']],
  ['kaicenat', 'Kai Cenat', ['irl', 'entertainment', 'live']],
  ['xqc', 'xQc', ['gaming', 'variety', 'live']],
  ['shroud', 'shroud', ['gaming', 'fps', 'live']],
  ['pokimane', 'pokimane', ['gaming', 'variety', 'live']],
  ['hasanabi', 'HasanAbi', ['news', 'politics', 'live']],
  ['lirik', 'LIRIK', ['gaming', 'variety', 'live']],
  ['summit1g', 'summit1g', ['gaming', 'fps', 'live']],
  ['timthetatman', 'TimTheTatman', ['gaming', 'comedy', 'live']],
  ['sodapoppin', 'Sodapoppin', ['gaming', 'variety', 'live']],
  ['caseoh_', 'CaseOh', ['gaming', 'comedy', 'live']],
];
