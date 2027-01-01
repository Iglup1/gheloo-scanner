(function() {
  if (window.__ghk_uit && window.__ghk_uit('pktdatabase')) return; // hidden in the menu = off
  if (document.getElementById('__pdb')) return;

  // Packet Database — every packet header the Leet client knows, searchable.
  // Source: OutgoingHeader / IncomingHeader constants in the client bundle (809 ids,
  // 2026-12-06). The list itself is on the site (core/data.js). Row: [dir, id, CONST, class, pkt.js name]
  //   class null  = header exists in the client but this build has no composer/event for it
  //   pkt.js null = header was missing from core/pkt.js (logger/sender show no name for it)
  // Regenerate both from a fresh client bundle when Leet updates.
  let STRUCT = {}, DESC = {}, ROWS = []; // from the site, when the window opens: core/data.js, list "packets"

  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function shortOf(cls, dir) {
    if (!cls) return null;
    if (window.shortName) { try { return window.shortName(cls, dir); } catch (_) {} }
    return cls.replace(/MessageComposer$|Composer$|MessageEvent$|Event$/, '');
  }

  // Mod = moderation / staff / sanctions / reports / chatlogs (CONST pattern).
  // Verborgen = header without class in this build, or an OUT composer the client never
  // creates (no "new <Composer>" anywhere in the bundle, 2026-12-18): only reachable by
  // sending it yourself (Sender). Regenerate HIDDEN_OUT with the bundle when Leet updates.
  const MOD_RE = /MOD(TOOL|ERAT)|_MOD_|SANCTION|CFH|CALL_FOR_HELP|ISSUE|STAFF|AMBASSADOR|CHAT_REVIEW|GUIDE_TICKET|CHATLOG|BAN_|_BANNED|MUTE|KICK|CAUTION/;
  const HIDDEN_OUT = new Set(["AUTHENTICATION", "INTERSTITIAL_SHOWN", "GET_INTERSTITIAL", "RENDER_ROOM", "RENDER_ROOM_THUMBNAIL", "PHOTO_COMPETITION", "OPEN_CAMPAIGN_CALENDAR_DOOR", "OPEN_CAMPAIGN_CALENDAR_DOOR_STAFF", "GET_BUNDLE_DISCOUNT_RULESET", "GET_CATALOG_PAGE_EXPIRATION", "GET_CATALOG_PAGE_WITH_EARLIEST_EXP", "GET_DIRECT_CLUB_BUY_AVAILABLE", "GET_HABBO_BASIC_MEMBERSHIP_EXTEND_OFFER", "GET_HABBO_CLUB_EXTEND_OFFER", "GET_IS_OFFER_GIFTABLE", "GET_LIMITED_OFFER_APPEARING_NEXT", "GET_NEXT_TARGETED_OFFER", "GET_SEASONAL_CALENDAR_DAILY_OFFER", "MARK_CATALOG_NEW_ADDITIONS_PAGE_OPENED", "PURCHASE_BASIC_MEMBERSHIP_EXTENSION", "PURCHASE_VIP_MEMBERSHIP_EXTENSION", "ROOM_AD_PURCHASE_INITIATED", "SET_TARGETTED_OFFER_STATE", "SHOP_TARGETED_OFFER_VIEWED", "FORWARD_TO_A_COMPETITION_ROOM", "FORWARD_TO_A_SUBMITTABLE_ROOM", "FORWARD_TO_RANDOM_COMPETITION_ROOM", "GET_CURRENT_TIMING_CODE", "GET_IS_USER_PART_OF_COMPETITION", "GET_SECONDS_UNTIL", "ROOM_COMPETITION_INIT", "SUBMIT_ROOM_TO_COMPETITION", "VOTE_FOR_ROOM", "CRAFT_SECRET", "GET_CRAFTING_RECIPES_AVAILABLE", "VISIT_USER", "ACCEPTGAMEINVITE", "GAMEUNLOADEDMESSAGE", "GETGAMEACHIEVEMENTSMESSAGE", "GETUSERGAMEACHIEVEMENTSMESSAGE", "LEAVEQUEUEMESSAGE", "RESETRESOLUTIONACHIEVEMENTMESSAGE", "GAMES_INIT", "GETWEEKLYGAMEREWARDWINNERS", "GAME2CHECKGAMEDIRECTORYSTATUSMESSAGE", "GAME2GAMECHATMESSAGE", "GAME2LOADSTAGEREADYMESSAGE", "GAME2PLAYAGAINMESSAGE", "GAME2REQUESTFULLSTATUSUPDATEMESSAGE", "GAME2GETWEEKLYFRIENDSLEADERBOARD", "GAME2GETWEEKLYLEADERBOARD", "GET_GIFT", "RESET_PHONE_NUMBER_STATE", "SET_PHONE_NUMBER_VERIFICATION_STATUS", "TRY_PHONE_NUMBER", "GET_FORUM_THREAD", "GET_UNREAD_FORUMS_COUNT", "UPDATE_FORUM_READ_MARKER", "DISCONNECT", "CLIENT_VARIABLES", "HANDSHAKE_INIT_DIFFIE", "HANDSHAKE_COMPLETE_DIFFIE", "CALL_FOR_HELP_FROM_SELFIE", "CHAT_REVIEW_GUIDE_DECIDES", "CHAT_REVIEW_GUIDE_DETACHED", "CHAT_REVIEW_GUIDE_VOTE", "CHAT_REVIEW_SESSION_CREATE", "GET_FAQ_CATEGORY", "GET_FAQ_TEXT", "GET_GUIDE_REPORTING_STATUS", "GET_QUIZ_QUESTIONS", "GUIDE_SESSION_IS_TYPING", "GUIDE_SESSION_REPORT", "POST_QUIZ_ANSWERS", "SEARCH_FAQS", "APPROVE_ALL_MEMBERSHIP_REQUESTS", "GROUP_UNBLOCK_MEMBER", "CAN_CREATE_ROOM", "CANCEL_ROOM_EVENT", "CONVERT_GLOBAL_ROOM_ID", "COMPETITION_ROOM_SEARCH", "FORWARD_TO_RANDOM_PROMOTED_ROOM", "FORWARD_TO_SOME_ROOM", "GET_CATEGORIES_WITH_USER_COUNT", "GET_OFFICIAL_ROOMS", "GET_POPULAR_ROOM_TAGS", "GUILD_BASE_SEARCH", "MY_FAVOURITE_ROOMS_SEARCH", "MY_FREQUENT_ROOM_HISTORY_SEARCH", "MY_FRIENDS_ROOM_SEARCH", "MY_GUILD_BASES_SEARCH", "MY_RECOMMENDED_ROOMS", "MY_ROOM_HISTORY_SEARCH", "MY_ROOM_RIGHTS_SEARCH", "MY_ROOMS_SEARCH", "POPULAR_ROOMS_SEARCH", "ROOM_AD_EVENT_TAB_CLICKED", "ROOM_AD_EVENT_TAB_VIEWED", "ROOM_AD_SEARCH", "ROOM_TEXT_SEARCH", "ROOMS_WHERE_MY_FRIENDS_ARE", "ROOMS_WITH_HIGHEST_SCORE_SEARCH", "SET_ROOM_SESSION_TAGS", "UPDATE_ROOM_THUMBNAIL", "NAVIGATOR_SEARCH_CLOSE", "NAVIGATOR_SEARCH_OPEN", "NAVIGATOR_SEARCH_SAVE", "NAVIGATOR_SETTINGS_SAVE", "NAVIGATOR_CATEGORY_LIST_MODE", "NAVIGATOR_DELETE_SAVED_SEARCH", "USER_EFFECT_ACTIVATE", "USER_EFFECT_ENABLE", "GET_BADGE_POINTS_LIMITS", "REQUESTABADGE", "GETISBADGEREQUESTFULFILLED", "REQUESTFURNIINVENTORYWHENNOTINROOM", "PET_SUPPLEMENT", "PET_SELECTED", "PETS_BREED", "PET_CANCEL_BREEDING", "PET_CONFIRM_BREEDING", "ROOM_SETTINGS_UPDATE_ROOM_CATEGORY_AND_TRADE", "WIRED_APPLY_SNAPSHOT", "MARKETPLACE_BUY_TOKENS", "REQUEST_SELL_ITEM", "REQUEST_MARKETPLACE_ITEM_STATS", "CLOSE_ISSUE_DEFAULT_ACTION", "MODTOOL_PREFERENCES", "MODTOOL_SANCTION", "COMMUNITY_GOAL_VOTE_COMPOSER", "CANCEL_QUEST", "FRIEND_REQUEST_QUEST_COMPLETE", "GET_COMMUNITY_GOAL_EARNED_PRIZES", "GET_COMMUNITY_GOAL_PROGRESS", "GET_CONCURRENT_USERS_GOAL_PROGRESS", "GET_CONCURRENT_USERS_REWARD", "GET_DAILY_QUEST", "GET_SEASONAL_QUESTS_ONLY", "OPEN_QUEST_TRACKER", "REDEEM_COMMUNITY_GOAL_PRIZE", "START_CAMPAIGN", "GET_SOUND_SETTINGS", "GET_SOUND_MACHINE_PLAYLIST", "HELPER_TALENT_TRACK", "TALENT_TRACK_GET_LEVEL", "NEW_USER_EXPERIENCE_GET_GIFTS", "WELCOME_OPEN_GIFT", "WELCOME_GIFT_CHANGE_EMAIL", "EMAIL_GET_STATUS", "EMAIL_CHANGE", "RENTABLE_SPACE_CANCEL_RENT", "RENTABLE_SPACE_RENT", "RENTABLE_SPACE_STATUS", "RECYCLER_STATUS", "TRACKING_PERFORMANCE_LOG", "TRACKING_LAG_WARNING_REPORT", "ROOM_DIRECTORY_ROOM_NETWORK_OPEN_CONNECTION", "RENTABLE_EXTEND_RENT_OR_BUYOUT_STRIP_ITEM", "RENTABLE_EXTEND_RENT_OR_BUYOUT_FURNI", "RENTABLE_GET_RENT_OR_BUYOUT_OFFER"]);
  // Field structure per packet, generated by tools/packets/packet_structs.js from the client
  // bundle (2026-12-18). Key "DIR:id" -> list of "t:name" (t = i int, s string, b bool,
  // h short, l long, d double, f float, y byte, ? unknown; '#' = count of the next block)
  // or {l: countName, f: [...]} for a repeated block. IN comes from the client's own parsers
  // (exact); OUT from the composer + the places that create it (types partly guessed).
  // Real examples found in our own code / docs (sendPacket calls, notes).
  // echte packets, live gevangen (2026-12-18, 2 rondes, 4 accounts): [expressie, bytes]
  const REAL = {"OUT:412":["{i:3996}{s:\"NORMAL\"}{i:-1}",22],"OUT:2312":["{i:5067507}{h:0}",12],"IN:2661":["{s:\"4\"}",9],"IN:758":["",6],"IN:2031":["{s:\"dynamic_heightmap\"}{i:5067507}",29],"OUT:21":["",6],"OUT:2300":["",6],"IN:2454":["{s:\"landscape\"}{s:\"0.0\"}",22],"IN:482":["{i:0}{b:true}",11],"IN:408":["{b:true}{b:true}{b:false}",9],"IN:2753":["{i:24}{i:576}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:16777472}{i:16777728}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:16777472}{i:16777728}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:33554944}{i:16777472}{i:16777728}{i:33554944}{i:33554944}{i:33554944}{i: …",1166],"IN:1301":["{b:true}{i:-1}{s:\"222222222222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r222222222222222233333222\\r222222222222222234443222\\r222222222222222234443222\\r222222222222222234443222\\r222222222222222233333222\\r222222222222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r222233322222222222222222\\r222233322222222222222222\\r222233322222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r222222222222222222222222\\r\"}{i:0}",617],"IN:1840":["{i:-1}{i:-1}{i:0}{i:0}{i:0}{i:0}{i:0}{i:0}{h:0}",40],"IN:374":["{i:1}{i:3277189}{s:\"Claude\"}{i:85}{i:1751395635}{i:925905965}{i:842608232}{i:1915564851}{i:842149172}{i:892232552}{i:758331699}{i:825045297}{i:808268084}{i:825306723}{i:1663906608}{i:859385137}{i:875639086}{i:1818701106}{i:925904177}{i:825241203}{i:1747792441}{i:808268081}{i:808347745}{i:758329650}{i:959263025}{i:805306368}{i:0}{i:83886080}{i:16777216}{i:16778034}{i:774897664}{i:131072}{i:65537}{i:1828717315}{i:1006632960}{i:33557571}{i:1818326372}{i:1696615525}{i:1734701568}{i:124}{h:-26880}",172],"IN:339":["",6],"IN:780":["{i:4}",10],"IN:2402":["{i:1}{i:197436}{s:\"b2813s185024s57096s57067s57038\"}",46],"IN:749":["{i:5067507}{b:true}",11],"OUT:2230":["{i:5067507}{i:1}{i:0}",18],"IN:1640":["{i:4}{i:5}{i:1}{i:1}{s:\"2.0\"}{i:2}{i:2}{s:\"/flatctrl 4//\"}{i:6}{i:1}{i:1}{s:\"2.0\"}{i:2}{i:2}{s:\"/flatctrl 1//\"}{i:7}{i:1}{i:1}{s:\"2.0\"}{i:2}{i:2}{s:\"/flatctrl 1//\"}{i:8}{i:1}{i:1}{s:\"2.0\"}{i:2}{i:2}{s:\"/flatctrl 1//\"}",170],"IN:3547":["{b:false}{i:0}{i:-1}",15],"IN:1778":["{i:1}{i:3277189}{s:\"Claude\"}{i:54}{i:4460971}{i:886730253}{i:10}{i:2}{i:0}{s:\"0.75\"}{s:\"0.25\"}{i:1}{i:0}{s:\"3\"}{i:-1}{i:1}{i:3277189}{i:4460970}{i:886730253}{i:8}{i:2}{i:0}{s:\"0.75\"}{s:\"0.25\"}{i:1}{i:0}{s:\"3\"}{i:-1}{i:1}{i:3277189}{i:4460969}{i:886730253}{i:4}{i:10}{i:0}{s:\"1.75\"}{s:\"0.25\"}{i:1}{i:0}{s:\"3\"}{i:-1}{i:1}{i:3277189}{i:4460968}{i:886730253}{i:4}{i:12}{i:0}{s:\"1.75\"}{s:\"0.25\"}{i:1}{i:0}{s:\"3\"}{i:-1}{i:1}{i:3277189}{i:4460967}{i:886730253}{i:4}{i:4}{i:0}{s:\"1.75\"}{s:\"0.25\"}{i:1}{i:0}{s:\"3\"}{i:-1}{i:1}{i:3277189}{i:4460979}{i:886730253}{i:8}{i:4}{i:0}{s:\"0.75\"}{s:\"0.25\"}{i:1}{i:0}{s:\"3\"}{i:-1}{i:1}{i:3277189}{i:4460978}{i:886730253}{i:17}{i:5}{i:0}{s:\"1.75\"}{s:\"0.25\"}{i:1}{i:0}{s:\"3 …",3014],"IN:1369":["{i:0}{i:0}",14],"IN:1112":["{i:0}{i:77}{h:21235}",16],"IN:687":["{i:16797010}{i:-218099645}{i:1818326372}{i:1696618092}{i:1868919412}{i:1920295680}{i:838960384}{i:105081953}{i:1969513728}{i:0}{i:1024}{i:6400}{i:0}{i:0}{i:0}{i:0}{i:536870912}{i:0}{i:134217728}{i:0}{i:0}{i:16777216}{i:65536}{i:0}{i:0}{i:0}{i:0}{h:0}",116],"OUT:2596":["",6],"OUT:1597":["",6],"IN:1717":["{i:5}{i:1}",14],"OUT:1314":["{s:\"pkt test Claude\"}{i:0}",27],"IN:1446":["{i:5}{s:\"pkt test Claude\"}{i:0}{i:0}{i:0}{i:15}",43],"OUT:1474":["",6],"OUT:2085":["{s:\"pkt shout\"}{i:0}",21],"IN:1036":["{i:5}{s:\"pkt shout\"}{i:0}{i:0}{i:0}{i:9}",37],"OUT:1543":["{s:\"Claude hoi\"}{i:0}",22],"IN:2704":["{i:6}{s:\"hoi\"}{i:0}{i:0}{i:0}{i:3}",31],"OUT:2080":["{i:1}",10],"IN:2233":["{i:5}{i:1}",14],"IN:3928":["",6],"OUT:2456":["{i:1}",10],"IN:1631":["{i:5}{i:1}",14],"OUT:1975":["{i:5}",10],"OUT:2235":["{i:1}",10],"OUT:3301":["{i:3}{i:3}",14],"OUT:3320":["{i:2}{i:3}",14],"OUT:99":["{i:4460971}{i:0}",14],"IN:2547":["{s:\"4460971\"}{i:0}{s:\"4\"}",22],"IN:558":["{i:1}{i:167903424}",14],"IN:122":["",6],"OUT:1752":["{i:0}",10],"OUT:2730":["{s:\"M\"}{s:\"hd-3704-29.hr-3322-45.ch-3931-110-1411.cc-3039-1411.lg-270-110.sh-290-110.ha-3129-110\"}",96],"IN:3920":["{i:-1}{s:\"hd-3704-29.hr-3322-45.ch-3931-110-1411.cc-3039-1411.lg-270-110.sh-290-110.ha-3129-110\"}{s:\"m\"}{s:\"\"}{i:31895}{i:0}",110],"IN:2429":["{s:\"hd-3704-29.hr-3322-45.ch-3931-110-1411.cc-3039-1411.lg-270-110.sh-290-110.ha-3129-110\"}{s:\"M\"}",96],"IN:411":["{i:2}{i:2}{b:false}",15],"IN:151":["{i:30}{i:0}",14],"IN:2033":["{b:false}{b:false}{b:true}",9],"IN:1255":["{i:3277189}{i:0}",14],"IN:513":["{i:100}{i:100}{i:100}{b:false}{b:false}{b:true}{i:0}{i:0}",29],"IN:2875":["{i:5060131}{i:5060131}",14],"IN:3151":["",6],"IN:340":["{i:0}",10],"IN:222":["{i:1}{i:1}{s:\"basejump\"}{s:\"68bbd2\"}{s:\"\"}{s:\"https://assets.thefastfoodgame.com/gamecenter/gamecenter_basejump/\"}{s:\"\"}",104],"IN:2893":["{i:0}{i:100}{i:0}",18],"IN:325":["{i:6}{s:\"sexual_content\"}{i:4}{s:\"explicit_sexual_talk\"}{i:1}{s:\"auto_ignore\"}{s:\"asking_for_cybersex\"}{i:2}{s:\"auto_ignore\"}{s:\"asking_for_sexual_webcam\"}{i:3}{s:\"auto_ignore\"}{s:\"sex_links\"}{i:30}{s:\"auto_ignore\"}{s:\"leet_rocks\"}{i:1}{s:\"reclame\"}{i:1337}{s:\"auto_ignore\"}{s:\"pii_meeting_irl\"}{i:2}{s:\"meet_irl\"}{i:6}{s:\"auto_ignore\"}{s:\"ask_or_spread_information\"}{i:8}{s:\"auto_ignore\"}{s:\"scamming\"}{i:5}{s:\"scamsite_retrolinks\"}{i:9}{s:\"auto_ignore\"}{s:\"buy_or_sell_furni\"}{i:10}{s:\"auto_ignore\"}{s:\"steal_furni\"}{i:11}{s:\"auto_ignore\"}{s:\"hack_scam_tricks\"}{i:32}{s:\"auto_ignore\"}{s:\"suspect_fraud\"}{i:33}{s:\"auto_ignore\"}{s:\"trolling_bad_behavior\"}{i:10}{s:\"bullying\"}{i:12}{s:\"auto_ignore\"}{s …",975],"IN:1992":["{i:0}{i:131077}{i:1953068140}{i:1694500161}{i:1818587764}{s:\"message\"}{i:35011682}{i:1045914988}{i:1802464544}{i:1869619276}{i:1701147680}{i:1215263845}{i:1815883618}{i:1042365538}{i:1916681533}{i:1027423549}{i:1027423549}{i:1027423549}{i:1027423549}{i:1027423549}{i:1027423330}{i:1916684399}{i:1763722092}{i:1635083365}{i:557605490}{i:1044144754}{i:1045589861}{i:1881172585}{i:1780510575}{i:1797286501}{i:544633449}{i:1701733477}{i:1847619169}{i:1634869324}{i:1701147680}{i:1215263845}{i:1816083554}{i:1916681314}{i:1916687481}{i:1881160802}{i:1044013933}{i:1681665890}{i:1042313069}{i:543846261}{i:1998596211}{i:1886544225}{i:1797874543}{i:1835884910}{i:1685006195}{i:544498976}{i:1650813801}{i:178 …",571],"IN:2531":["{s:\"xmas17\"}{i:0}{i:1114112}{i:1638400}{i:131072}{i:327680}{i:393216}{i:1048575}{i:-65536}{i:0}{i:65536}{i:131072}{i:196608}{i:262144}{i:458752}{i:524288}{i:589824}{i:655360}{i:720896}{i:786432}{i:851968}{i:917504}{h:15}",100],"IN:2107":["{i:322}{i:13}{s:\"ACH_RoomDecoHosting13\"}{i:17790}{i:37790}{i:100}{i:0}{i:18064}{i:1651}{i:1868786017}{i:1811939328}{i:5120}{h:0}{b:false}",76],"OUT:357":["",6],"OUT:219":["",6],"OUT:273":["",6],"OUT:3333":["",6],"OUT:813":["",6],"OUT:2487":["",6],"OUT:487":["",6],"OUT:869":["",6],"OUT:1827":["",6],"IN:2018":["{i:4}{i:0}{i:52960}{i:5}{i:10}{i:102}{i:191}{i:103}{i:50}",42],"IN:3475":["{s:\"10017679.0\"}",18],"IN:2725":["{i:3277189}{s:\"Claude\"}{s:\"hd-3704-29.hr-3322-45.ch-3931-110-1411.cc-3039-1411.lg-270-110.sh-290-110.ha-3129-110\"}{s:\"M\"}{i:6}{i:1668047221}{i:1684340992}{i:2048}{i:2560}{i:2561}{s:\"18 Dec 2026 at 18:28\"}{i:256}{h:0}{b:false}",161],"OUT:3027":["",6],"OUT:1782":["",6],"IN:1452":["{i:2147483647}{i:100}{i:2}",18],"IN:2586":["{i:15}{s:\"SAFE_CHAT\"}{i:256}{i:121850196}{i:1230652750}{i:256}{i:155604300}{i:1281311560}{i:1096024064}{i:16778580}{i:1380009029}{i:256}{i:341200724}{i:1163872590}{i:1598246733}{i:1346720841}{i:1414090574}{i:1392518770}{i:1701934441}{i:1919249765}{i:1853107829}{i:1852208492}{i:1718185068}{i:1701064296}{i:1701605477}{i:1918856293}{i:1986358367}{i:838926342}{i:1313167199}{i:1430847488}{i:16782917}{i:1481655634}{i:1229800782}{i:1413565535}{i:1128808788}{i:1598178644}{i:1090519041}{s:\"HEIGHTMAP_EDITOR_BETA\"}{s:\"requirement.unfulfilled.feature_disabled\"}{i:16782405}{i:1481655634}{i:1229800782}{i:1413565535}{i:1414483788}{i:1111577088}{i:65542}{i:1128353093}{i:1379991552}{i:16781122}{i:1430867012} …",392],"IN:1968":["{i:31895}",10],"IN:717":["{i:65}{i:17660967}{s:\"NB355\"}{i:17660966}{s:\"NB585\"}{i:17654739}{s:\"ACH_FreezeWinner2\"}{i:17654738}{s:\"ACH_EsA2\"}{i:17654737}{s:\"ACH_FreezePlayer2\"}{i:17654732}{s:\"ACH_BattleBallWinner1\"}{i:17654731}{s:\"ACH_BattleBallPlayer1\"}{i:17653116}{s:\"ACH_AddFriend1\"}{i:17653100}{s:\"ACH_TradeCount1\"}{i:17653098}{s:\"ACH_CoinValueTraded2\"}{i:17653031}{s:\"ACH_SelfRelationships1\"}{i:17645662}{s:\"ACH_NightOwl1\"}{i:17645626}{s:\"ACH_CoolSchool1\"}{i:17645414}{s:\"ACH_BadgesBought1\"}{i:17645413}{s:\"ACH_TimeSpentRoomTypeChat15\"}{i:17645186}{s:\"ACH_SelfEffects1\"}{i:17645154}{s:\"ACH_Bot7\"}{i:17645147}{s:\"ACH_RoomDecoFloor13\"}{i:17645133}{s:\"ACH_SelfDance1\"}{i:17645132}{s:\"ACH_SelfWave1\"}{i:17645130}{s:\"ACH_LegDay1 …",1325],"OUT:3898":["",6],"IN:3625":["{i:6}{s:\"social\"}{i:0}{i:6}{i:0}{i:2}{i:3909}{i:1314145618}{i:1330923589}{i:1381192271}{i:1330446338}{i:1597112320}{i:655375}{i:1162761285}{i:1380930632}{i:1163023186}{i:1330597120}{i:0}{i:256}{i:0}{i:1}{s:\"identity\"}{i:0}{i:3}{i:0}{i:3}{i:3139}{i:1212239431}{i:1162234183}{i:1431454976}{i:39793152}{i:2560}{i:205736001}{i:1313293638}{i:1229411666}{i:1157627904}{i:0}{i:16777216}{i:0}{i:65543}{i:1702391916}{i:1869767936}{i:0}{i:4096}{i:0}{i:1024}{s:\"FINDLIFEGUARDTOWER\"}{s:\"_2\"}{i:10}{s:\"FINDLIFEGUARDTOWER\"}{i:0}{i:3529}{i:0}{i:10}{i:1952540474}{i:1937011297}{i:1852047616}{i:208826223}{i:1834967669}{i:1768711269}{i:1912602624}{i:0}{i:134217728}{i:0}{i:16777224}{i:1297045061}{i:1230259533}{s:\"_2\" …",518],"IN:1745":["{s:\"2013-05-08 13:0\"}{s:\"gamesmaker\"}",35],"IN:286":["{i:1}{i:1}{s:\"Leet Hotel\"}{i:60705893}{i:1702109289}{i:1931502949}{i:1847617647}{i:1952803872}{i:2002870642}{i:1651075616}{i:2003116150}{i:1869574766}{i:1634559340}{i:1768581920}{i:1734703717}{i:1819044199}{i:1751476580}{i:544696684}{i:1818586656}{i:1668441539}{i:-1418566290}{i:773866601}{i:1948281203}{i:544173677}{i:1869047148}{i:1768581920}{i:2054123108}{i:1701978226}{i:1701274988}{i:1932271734}{i:1634624609}{i:1634869348}{i:1635000439}{i:1696622703}{i:1885695520}{i:1684108320}{i:1768252517}{i:1919247726}{i:544893283}{i:1746952545}{i:1847616613}{i:544632684}{i:1734700644}{i:1696620902}{i:1936749153}{i:1801809440}{i:1752135012}{i:1949187170}{i:1916681314}{i:1916715959}{i:542076519}{i:170186 …",1020],"IN:1562":["{i:6}{i:32}{i:2507881}{i:1852142195}{i:740323941}{i:1937006965}{i:1918987892}{i:1932271715}{i:1634124713}{i:1931502958}{i:543451507}{i:1668228979}{i:16777216}{i:0}{i:7424}{i:524511337}{i:1819028512}{i:1667785076}{i:757097838}{i:543451507}{i:1668641651}{i:1768238437}{i:1952540517}{i:16777216}{i:0}{i:7680}{i:156398953}{i:1818588257}{i:1734672640}{i:0}{i:0}{i:520096583}{i:1634559347}{i:543519841}{i:1734672640}{i:0}{i:0}{i:553651794}{i:1869374832}{i:1818327328}{i:1702125927}{i:1694564352}{i:0}{i:36}{s:\"Overig\"}{i:16777216}{h:0}{b:false}",197],"IN:3244":["{i:1}{i:1}{s:\"Promoted Rooms\"}{b:true}",31],"IN:1723":["{i:0}",10],"IN:1797":["{i:699}{b:true}",11],"IN:804":["{i:5347}{s:\"NORMAL\"}{s:\"default_3x3\"}{i:2}{s:\"catalogus_leethotel_header\"}{s:\"catalogus_ltdzeldzaams_teaser\"}{i:0}{i:0}{i:0}{b:false}",107],"IN:2182":["{i:4473477}{i:784}{s:\"ChloeKardashian\"}",31],"OUT:105":["",6],"IN:806":["{i:108}{i:1}{i:144}{s:\"ACH_SelfWave1\"}{i:100}{i:100}{i:0}{i:10}{i:21}{i:5}{i:1953460076}{h:29440}",63],"IN:2103":["{i:1}{i:4}{i:1}{i:0}",22],"IN:2493":["{i:0}{s:\"ACH_SelfWave1\"}",25],"IN:2275":["{i:135052}{i:100}{i:0}",18],"OUT:248":["{i:4460971}{i:10}{i:2}{i:0}",22],"OUT:351":["",6],"OUT:196":["{s:\"citizenship\"}",19],"IN:305":["{i:109}{i:1}{i:1}{s:\"ACH_AvatarLooks1\"}{i:0}{i:1}{i:100}{i:0}{i:1}{i:16779369}{i:1684369012}{i:1769240832}{i:0}{i:16777216}{i:0}{i:33554432}{i:16779841}{i:1128816461}{i:1869902959}{i:822083584}{i:0}{i:16777216}{i:1677721600}{i:0}{i:8}{i:1768187246}{i:1953068153}{i:0}{i:65536}{i:0}{i:196608}{i:65551}{i:1094928479}{i:1131570529}{i:1952797295}{i:1869426944}{i:0}{i:256}{i:25600}{i:0}{i:257}{s:\"identity\"}{i:0}{i:65536}{i:0}{i:262144}{i:65550}{i:1094928479}{i:1097098310}{i:1919509870}{i:1680932864}{i:0}{i:65536}{i:6553600}{i:0}{i:65792}{i:108228451}{i:1767992320}{i:0}{i:16777216}{i:0}{i:100663296}{i:16781121}{i:1128816449}{i:1986098273}{i:1918132583}{i:1932591104}{i:0}{i:65536}{i:6553600}{i:0}{i:0 …",7450],"OUT:223":["",6],"OUT:249":["{s:\"official_view\"}{s:\"\"}",23],"IN:2690":["{s:\"official_view\"}{i:0}{i:131085}{i:1868981865}{i:1667850604}{i:762474351}{i:1946157056}{i:0}{i:1}{i:7}{i:5060131}{s:\"Welkomstlounge\"}{i:4021548}{s:\"Leet Staff\"}{i:0}{i:17}{i:150}{i:0}{i:131072}{i:23003136}{i:0}{i:2359296}{i:0}{i:65576}{i:926365027}{i:1664497974}{i:758263862}{i:875377713}{i:808922424}{i:876098861}{i:862151224}{i:909140280}{i:945906486}{i:779120231}{i:4906763}{s:\"Theater\"}{i:3411653}{s:\"Remy\"}{i:0}{i:0}{i:300}{i:0}{i:0}{i:5439488}{i:0}{i:2097152}{i:0}{i:65547}{i:876163126}{i:926298926}{i:1886283520}{i:1253939968}{i:206333285}{i:1948273775}{i:1952805481}{i:1778402022}{i:1056966476}{i:1869899122}{i:1768554496}{i:0}{i:917504}{i:9830400}{i:2}{i:566}{i:0}{i:30}{i:0}{i:1}{s:\"48982 …",3833],"OUT:367":["",6],"IN:420":["{i:7}{i:197436}{s:\"Claude Leger\"}{s:\"b2813s185024s57096s57067s57038\"}{s:\"ec7600\"}{s:\"373737\"}{i:16790017}{i:-2063597565}{i:49479683}{i:538976256}{i:207763769}{i:808547122}{i:825372720}{i:872416818}{i:875705394}{i:872416818}{i:875705394}{i:872415300}{i:-1307770624}{i:50535936}{i:356740193}{i:1969513773}{i:1383427616}{i:1348563827}{i:540160301}{i:842334226}{i:1647326513}{i:863187506}{i:808531059}{i:825702448}{i:825753606}{i:1717986358}{i:808517638}{i:1681143393}{i:808452352}{i:838960384}{i:197405}{s:\"Claude-Run Pass 16-20\"}{s:\"b0513s22094s177098\"}{s:\"eb2929\"}{s:\"ec7600\"}{i:16790017}{i:-2063597565}{i:52166677}{i:1131176309}{i:1684352338}{i:1970151504}{i:1634956064}{i:825306417}{i:889197154}{i:8 …",469],"OUT:373":["",6],"IN:376":["{s:\"RIGHTS\"}{s:\"RIGHTS\"}",22],"OUT:398":["",6],"IN:3164":["{i:6}{i:1}{i:2}{i:9}{s:\"dbz_cell_turntable_rip\"}{i:1}{s:\"s\"}{i:886665592}{s:\"dbz_freezer_turntable_rip\"}{i:1}{s:\"s\"}{i:886665591}{s:\"dbz_vegeta_turntable_rip\"}{i:1}{s:\"s\"}{i:886665593}{s:\"dbz_crystal_ball_lab_sorb_rip\"}{i:1}{s:\"s\"}{i:886665582}{s:\"dbz_capsule_corp_sorb_rip\"}{i:1}{s:\"s\"}{i:886665594}{s:\"dbz_vegeta_pillar_rip\"}{i:1}{s:\"s\"}{i:886665596}{s:\"dbz_divine_pillar_rip\"}{i:1}{s:\"s\"}{i:886665598}{s:\"dbz_laser_pillar_rip\"}{i:1}{s:\"s\"}{i:886665595}{s:\"dbz_crystal_ball_pillar_rip\"}{i:1}{s:\"s\"}{i:886665597}{i:2}{i:4}{i:7}{s:\"dbz_sofa_freezer_rip\"}{i:1}{s:\"s\"}{i:886665589}{s:\"dbz_pilot_throne_rip\"}{i:1}{s:\"s\"}{i:886665590}{s:\"dbz_crystal_ball_pillow_rip\"}{i:1}{s:\"s\"}{i:886665587}{s:\"pillow_k …",1361],"OUT:410":["",6],"OUT:418":["",6],"IN:2234":["{i:16777216}{i:16777216}{i:167772173}{i:738197517}{i:754974733}{i:771751949}{i:788529165}{i:805306381}{i:822083597}{i:838860813}{i:855638029}{i:872415245}{i:889192448}{i:134217728}{i:0}{i:16777216}{i:33554432}{i:50331648}{i:67108864}{i:83886080}{i:100663296}{i:134217728}{i:184549376}{i:0}{i:16777216}{i:33554432}{i:50331648}{i:67108864}{i:83886080}{i:100663296}{i:117440512}{i:134217728}{i:150994944}{i:167772160}{i:117440512}{i:-1157627904}{i:-1140850688}{i:-1124073472}{i:-1107296256}{i:-1090519040}{i:-1073741824}{b:true}",171],"IN:2347":["{i:100}{i:6}{i:1}{i:1}{i:2}{i:40}{i:99}",34],"OUT:798":["",6],"IN:2159":["{i:100}{i:45}{i:3211246}{s:\"Labo\"}{i:19789}{i:285214028}{i:1633840946}{i:19789}{i:335555139}{i:1818326372}{i:1697469045}{i:1847648922}{i:-1591718811}{i:1986358304}{i:808526050}{i:-1700716478}{i:1869575213}{i:1936028021}{i:1701737577}{i:1694498893}{i:1293221908}{i:1298229097}{i:1663914613}{i:1847652511}{i:-1800527796}{i:1868718713}{i:19789}{i:956310595}{i:1818326372}{i:1697469045}{i:1847648922}{i:-1591718811}{i:1986358304}{i:808591586}{i:-1700716464}{i:1768255587}{i:1868850432}{i:5066065}{i:2442092}{i:1635083365}{i:760378734}{i:551721633}{i:541877622}{i:1701584944}{i:857793178}{i:-1591719570}{i:1952805490}{i:1970304000}{i:5066076}{i:2900844}{i:1635083365}{i:760378734}{i:551721633}{i:541877622 …",1430],"IN:2238":["{i:29}{i:1}{s:\"base_basic_1.gif\"}{i:0}{i:131088}{i:1650553701}{i:1600282995}{i:1768120114}{i:778529126}{i:0}{i:196624}{i:1650553701}{i:1600282995}{i:1768120115}{i:778529126}{i:0}{i:262160}{i:1650553701}{i:1600282995}{i:1768120116}{i:778529126}{i:0}{i:327696}{i:1650553701}{i:1600282995}{i:1768120117}{i:778529126}{i:0}{i:393235}{i:1650553701}{i:1600218230}{i:1634624357}{i:1683960110}{i:1734960640}{i:0}{i:117445474}{i:1634952543}{i:1633973857}{i:1852007780}{i:1597124199}{i:1768292352}{i:8}{s:\"base_advanced_3.gif\"}{i:0}{i:589843}{i:1650553701}{i:1600218230}{i:1634624357}{i:1683960878}{i:1734960640}{i:0}{i:167777634}{i:1634952543}{i:1735355492}{i:1597071216}{i:1634890802}{i:778529126}{s:\"base_gol …",9806],"OUT:826":["",6],"OUT:957":["",6],"OUT:1075":["",6],"IN:2468":["{i:0}{i:83905870}{i:-1962929598}{i:1702322539}{i:1701999392}{i:1987014514}{i:1650812268}{i:1677721677}{i:1351221273}{i:1399874917}{i:1679835765}{i:1768711269}{i:1914731552}{i:1265985899}{i:1701737578}{i:1694498893}{i:1372192808}{i:1297044559}{i:1377849921}{i:1128616481}{i:542591310}{i:540356656}{i:541213472}{i:677867365}{i:1768235120}{i:1663069807}{i:1684629289}{i:19796}{i:2113932626}{i:1868722036}{i:761750902}{i:1701013620}{i:19796}{i:-1157622955}{i:1970435941}{i:1919626608}{i:1818324581}{i:1952543337}{h:30061}{b:false}",161],"OUT:1145":["",6],"OUT:1190":["",6],"OUT:1325":["",6],"OUT:1342":["",6],"OUT:1343":["",6],"OUT:1435":["",6],"OUT:2091":["{i:3277189}",10],"IN:1087":["{i:3277189}{i:0}",14],"OUT:2105":["",6],"OUT:2110":["",6],"IN:518":["{i:359}{i:358}{i:425}{i:592}{b:false}{i:0}",27],"IN:3052":["{i:4}{s:\"official_view\"}{i:0}{s:\"hotel_view\"}{i:0}{s:\"games_view\"}{i:0}{s:\"myworld_view\"}{i:0}",79],"IN:3104":["{i:0}",10],"IN:3984":["{i:4}{i:-4}{s:\"official-root\"}{i:0}{i:-3}{s:\"popular\"}{i:0}{i:-2}{s:\"my\"}{i:0}{i:-1}{s:\"favorites\"}{i:0}",81],"IN:1543":["{i:0}",10],"OUT:2127":["{s:\"citizenship\"}",19],"OUT:2138":["{i:3277189}",10],"IN:2016":["{i:3277189}{i:0}",14],"OUT:2249":["{s:\"Claude\"}",14],"IN:3898":["{i:3277189}{s:\"Claude\"}{s:\"hd-3704-29.hr-3322-45.ch-3931-110-1411.cc-3039-1411.lg-270-110.sh-290-110.ha-3129-110\"}{i:33}{i:808660785}{i:825176624}{i:825691405}{i:1013071429}{i:1986358900}{i:541877622}{i:1701591612}{i:794967584}{i:805306492}{i:-1761607680}{i:369098752}{i:7}{i:197436}{s:\"Claude Leger\"}{s:\"b2813s185024s57096s57067s57038\"}{s:\"109\"}{s:\"107\"}{i:33554431}{i:-16777213}{i:49479683}{i:538976256}{i:207763769}{i:808547122}{i:825372720}{i:872416049}{i:909246467}{i:825243648}{i:-1}{i:16777987}{i:503321923}{i:1818326372}{i:1697469045}{i:1847611489}{i:1936924722}{i:825045557}{s:\"b0513s22014s178018\"}{s:\"118\"}{s:\"74\"}{i:16777215}{i:-16777213}{i:52232213}{i:1131176309}{i:1684352338}{i:19701515 …",615],"OUT:2991":["{i:197436}{b:false}",11],"IN:1702":["{i:197436}{b:true}{i:2}{s:\"Claude Leger\"}{s:\"Bouwhulpen van Claude\\r\\r(Groep ID: 197436)\"}{s:\"b2813s185024s57096s57067s57038\"}{i:5067210}{s:\"MOTOR RACER! WIN 500 BC (goeie pc nodig)\"}{i:1}{i:4}{b:true}{s:\"27-11-2026\"}{b:true}{b:true}{s:\"Claude\"}{b:false}{b:true}{i:0}{b:false}{s:\"hd-3704-29.hr-3322-45.ch-3931-110-1411.cc-3039-1411.lg-270-110.sh-290-110.ha-3129-110\"}",275],"OUT:2267":["{i:5067507}",10],"IN:1869":["{i:5067507}{i:0}",14],"OUT:2277":["",6],"OUT:2388":["",6],"OUT:2462":["",6],"OUT:2578":["",6],"OUT:2597":["",6],"IN:1823":["{b:true}{i:1}{i:10}{i:5}{i:1}{i:50000}{i:48}{i:7}",35],"OUT:2742":["",6],"IN:3315":["{i:1}{i:4}{i:1}{s:\"hd-180-1015.hr-3322-45.ch-3234-94.lg-3058-3310.sh-908-62.ea-3169-62.he-11530-62\"}{s:\"M\"}{i:2}{s:\"hd-180-1015.hr-3322-45.ch-3234-3332.lg-3058-3310.sh-908-62.ea-3169-62.he-11530-62\"}{s:\"M\"}{i:3}{s:\"hd-180-1015.hr-3322-45.ch-3234-3332.lg-3058-3310.sh-908-62.ea-3169-62.he-11530-62\"}{s:\"M\"}{i:4}{s:\"hd-180-1015.hr-3322-45.ch-3234-3332.lg-3058-3310.sh-908-62.ea-3169-62.he-11530-62\"}{s:\"M\"}",372],"OUT:2769":["",6],"OUT:2908":["",6],"OUT:3095":["",6],"IN:3522":["{i:1}{i:1}{i:1}{i:237623}{s:\"dAS\"}{i:50}{i:0}{s:\"FFFFFF\"}{i:0}{i:0}{i:0}",55],"OUT:3129":["{i:5067507}",10],"IN:1498":["{i:5067507}{s:\"Claude Vloertruc\"}{i:0}{i:196608}{i:2097152}{i:1638400}{i:9830400}{i:0}{i:0}{i:0}{i:0}{i:65536}{i:0}{i:65535}{i:-65536}{i:0}{i:0}{i:0}{i:0}{i:256}{i:0}{i:256}{h:0}{b:false}",111],"OUT:3135":["",6],"OUT:3150":["",6],"IN:994":["{i:5}{i:0}{i:2000}{i:4576730}{s:\"S\"}{i:4576730}{i:3685}{i:1}{i:0}{i:1}{i:16842751}{i:-65025}{i:-256}{i:0}{i:17877}{i:-620756653}{i:4576731}{i:886730623}{i:1}{i:0}{i:1}{i:16842751}{i:-65025}{i:-256}{i:0}{i:17877}{i:-603979437}{i:4576732}{i:886730623}{i:1}{i:0}{i:1}{i:16842751}{i:-65025}{i:-256}{i:0}{i:17877}{i:-587202221}{i:4576733}{i:886730623}{i:1}{i:0}{i:1}{i:16842751}{i:-65025}{i:-256}{i:0}{i:17877}{i:-570425005}{i:4576734}{i:886607812}{i:1}{i:0}{i:1}{i:16842751}{i:-65025}{i:-256}{i:0}{i:17877}{i:-553647789}{i:4576735}{i:886607812}{i:1}{i:0}{i:1}{i:16842751}{i:-65025}{i:-256}{i:0}{i:17877}{i:-536870573}{i:4576736}{i:886730253}{i:1}{i:0}{i:1}{i:16842751}{i:-65025}{i:-256}{i:0}{i:17877}{i:- …",88453],"OUT:3257":["",6],"OUT:3265":["{i:3277189}{b:true}",11],"OUT:3267":["",6],"IN:1121":["{i:0}",10],"OUT:3285":["{i:1}",10],"OUT:3385":["{i:5067507}",10],"IN:1284":["{i:5067507}{i:3}{i:3252083}{s:\"Claude2\"}{i:3252075}{s:\"Claude1\"}{i:3277123}{s:\"Claude3\"}",53],"OUT:3500":["",6],"OUT:3786":["",6],"IN:3463":["{i:0}",10],"OUT:3848":["",6],"IN:3086":["{i:12}{i:204053}{s:\"Claude\"}{s:\"Beeb beeb boop beep!\"}{s:\"m\"}{s:\"hr-3020-34.hd-3091-2.ch-225-92.lg-3058-100.sh-3089-1338.ca-3084-78-108.wa-2005\"}{i:204056}{s:\"Schaduw Rood\"}{s:\"Beeb beeb boop beep!\"}{s:\"m\"}{s:\"hd-180-1015.hr-3322-45.ch-3234-1267.lg-3058-3310.sh-908-62.ea-3169-62.he-11530-62\"}{i:204057}{s:\"Proefbot\"}{s:\"Beeb beeb boop beep!\"}{s:\"m\"}{s:\"hr-3020-34.hd-3091-2.ch-225-92.lg-3058-100.sh-3089-1338.ca-3084-78-108.wa-2005\"}{i:204058}{s:\"Schaduw Groen\"}{s:\"Beeb beeb boop beep!\"}{s:\"m\"}{s:\"hd-180-1015.hr-3322-45.ch-3234-1191.lg-3058-3310.sh-908-62.ea-3169-62.he-11530-62\"}{i:204059}{s:\"Schaduw Blauw\"}{s:\"Beeb beeb boop beep!\"}{s:\"m\"}{s:\"hd-180-1015.hr-3322-45.ch-3234-1424.lg-3058-3310.sh …",1556],"OUT:2486":["{b:false}",7],"OUT:1481":["{i:2}",10],"IN:217":["{i:6}{s:\"\"}",12],"OUT:2551":["",6],"IN:3776":["{i:4558377}{i:886730253}{i:11}{i:2}{i:0}{s:\"2.0\"}{s:\"0.75\"}{i:1}{i:0}{s:\"1\"}{i:-1}{i:1}{i:3277189}",60],"IN:3884":["{i:0}{i:0}",14],"OUT:603":["",6],"OUT:3782":["",6],"OUT:1371":["",6],"OUT:2813":["",6],"OUT:1687":["",6],"OUT:3559":["",6],"IN:3990":["{i:45}{i:3}{i:3}{i:3}{i:4}{i:3}{i:5}{i:3}{i:10}{i:3}{i:11}{i:3}{i:12}{i:3}{i:16}{i:3}{i:17}{i:3}{i:18}{i:4}{i:3}{i:4}{i:4}{i:4}{i:5}{i:4}{i:10}{i:4}{i:11}{i:4}{i:12}{i:4}{i:16}{i:4}{i:17}{i:4}{i:18}{i:5}{i:3}{i:5}{i:4}{i:5}{i:5}{i:5}{i:10}{i:5}{i:11}{i:5}{i:12}{i:5}{i:16}{i:5}{i:17}{i:5}{i:18}{i:8}{i:2}{i:8}{i:3}{i:8}{i:4}{i:9}{i:2}{i:9}{i:3}{i:9}{i:4}{i:10}{i:2}{i:10}{i:3}{i:10}{i:4}{i:15}{i:3}{i:15}{i:4}{i:15}{i:5}{i:16}{i:3}{i:16}{i:4}{i:16}{i:5}{i:17}{i:3}{i:17}{i:4}{i:17}{i:5}",370],"IN:1664":["{i:1}{i:1}{i:2}",18],"OUT:437":["",6],"IN:430":["{i:25}{i:1}{s:\"FRAME\"}{s:\"Kuromi\"}{i:50}{i:103}{i:0}{i:33555782}{i:1380011333}{s:\"Snoopy\"}{i:50}{i:103}{i:0}{i:50332998}{i:1380011333}{s:\"Sakura\"}{i:50}{i:103}{i:0}{i:67110214}{i:1380011333}{s:\"Hello Kitty\"}{i:50}{i:103}{i:0}{i:83887430}{i:1380011333}{s:\"Cinnamoroll\"}{i:50}{i:103}{i:0}{i:100664646}{i:1380011333}{s:\"Dragonrojo\"}{i:50}{i:103}{i:0}{i:117441862}{i:1380011333}{s:\"Akatsuki\"}{i:50}{i:103}{i:0}{i:134219078}{i:1380011333}{s:\"Tokio\"}{i:50}{i:103}{i:0}{i:150996294}{i:1380011333}{s:\"Ijsbeer\"}{i:50}{i:103}{i:0}{i:167773510}{i:1380011333}{s:\"Kirby\"}{i:50}{i:103}{i:0}{i:184550726}{i:1380011333}{s:\"My Melody\"}{i:50}{i:103}{i:0}{i:201327942}{i:1380011333}{s:\"Kraai\"}{i:50}{i:103}{i:0}{i:21810 …",800],"OUT:2688":["",6],"OUT:3872":["",6],"OUT:2304":["",6],"IN:2602":["{i:2}{i:4819107}{i:94}{i:4819108}{i:90}",26],"OUT:336":["",6],"OUT:3082":["{i:2}{i:94}{i:90}",18],"OUT:375":["",6],"IN:406":["{b:true}{b:false}{b:false}",9],"IN:1167":["{i:1106}{i:903}{i:0}",18],"OUT:1229":["",6],"OUT:1523":["",6],"OUT:1756":["{i:0}",10],"OUT:2167":["",6],"OUT:2529":["",6],"OUT:2912":["",6],"OUT:3086":["",6]};
  // OUT->IN gemeten (18-12): welk antwoord de server terugstuurt. back = omgekeerd.
  const ANSWER = {"fwd":{"OUT:219":[305],"OUT:249":[2690],"OUT:367":[420],"OUT:373":[376],"OUT:375":[406],"OUT:398":[3164],"OUT:418":[2234,2347],"OUT:798":[2159],"OUT:813":[2238],"OUT:1075":[2468],"OUT:1195":[1032],"OUT:1782":[3244],"OUT:1827":[1745,3005,286],"OUT:2091":[1087],"OUT:2105":[3884],"OUT:2110":[518,3052,3104,3984,1543],"OUT:2230":[687],"OUT:2304":[2602],"OUT:2597":[1823],"OUT:2742":[3315],"OUT:2781":[3130,280,2107],"OUT:3027":[1562],"OUT:3095":[3522],"OUT:3129":[1498,1869],"OUT:3150":[994],"OUT:3267":[1121],"OUT:3333":[3625],"OUT:3385":[1284],"OUT:3559":[3990,1664],"OUT:3786":[3463],"OUT:3848":[3086],"OUT:422":[423],"OUT:437":[430],"OUT:516":[1210,160,687,758,2031,2454,482,408,2753,1301,780,2402,749],"OUT:2138":[2016],"OUT:2267":[1869],"OUT:2746":[2221],"OUT:381":[385],"OUT:387":[386]},"back":{"IN:305":[219],"IN:2690":[249],"IN:420":[367],"IN:376":[373],"IN:406":[375],"IN:3164":[398],"IN:2234":[418],"IN:2347":[418],"IN:2159":[798],"IN:2238":[813],"IN:2468":[1075],"IN:1032":[1195],"IN:3244":[1782],"IN:1745":[1827],"IN:3005":[1827],"IN:286":[1827],"IN:1087":[2091],"IN:3884":[2105],"IN:518":[2110],"IN:3052":[2110],"IN:3104":[2110],"IN:3984":[2110],"IN:1543":[2110],"IN:687":[2230,516],"IN:2602":[2304],"IN:1823":[2597],"IN:3315":[2742],"IN:3130":[2781],"IN:280":[2781],"IN:2107":[2781],"IN:1562":[3027],"IN:3522":[3095],"IN:1498":[3129],"IN:1869":[3129,2267],"IN:994":[3150],"IN:1121":[3267],"IN:3625":[3333],"IN:1284":[3385],"IN:3990":[3559],"IN:1664":[3559],"IN:3463":[3786],"IN:3086":[3848],"IN:423":[422],"IN:430":[437],"IN:1210":[516],"IN:160":[516],"IN:758":[516],"IN:2031":[516],"IN:2454":[516],"IN:482":[516],"IN:408":[516],"IN:2753":[516],"IN:1301":[516],"IN:780":[516],"IN:2402":[516],"IN:749":[516],"IN:2016":[2138],"IN:2221":[2746],"IN:385":[381],"IN:386":[387]}};
  const EXAMPLES = {"OUT:1195":"{s:mode}  (Logger/extensions/settings/verborgen.js)","OUT:412":"{i:pageId}{i:-1}{s:mode}  (Logger/extensions/settings/verborgen.js)","OUT:230":"{s:\"name\"}{s:\"desc\"}{i:room}{i:3}{i:11}{i:length}mapviv}').join('  (tools/claude-maze/labo/groep_maak.js)","OUT:3435":"{i:groeps-id}{i:1}{i:1}  (tools/claude-maze/LABO_RUN.md)","OUT:1764":"{i:groeps-id}{i:kleurA-id}{i:kleurB-id}  (tools/claude-maze/LABO_RUN.md)","OUT:1991":"{i:group}{i:length}mapviv}').join('  (tools/claude-maze/labo/groep_stijl.js)","OUT:3386":"{i:groeps-id}{i:user-id}  (tools/claude-maze/LABO_RUN.md)","OUT:882":"{i:groeps-id}  (tools/claude-maze/LABO_RUN.md)","OUT:2765":"{i:deur}  (tools/claude-maze/LABO_RUN.md)","OUT:2880":"{i:meubel-id}{i:tint0-255}{i:verzadiging0-255}{i:helderheid0-255}  (tools/claude-maze/LABO_RUN.md)","OUT:3129":"{i:5066005}  (tools/claude-maze/thema/magicrun/live/backup_5066005_2026-11-30/backup.js)","OUT:1969":"{i:kamer}{s:naam}{s:beschrijving}{i:deurstatus}{s:wachtwoord}{i:max}{i:categorie}{i:aantaltags}  (tools/claude-maze/LABO_RUN.md)","OUT:2249":"{s:\"kadet\"}  (tools/claude-maze/LABO_RUN.md)","OUT:808":"{i:${IDS[n]}}  (tools/ruimteschip/metingen/lab2/rb.js)","OUT:3385":"{i:kamer}  (tools/claude-maze/LABO_RUN.md)","OUT:3839":"{i:id}{i:hoogte×100}  (tools/wired-lab/leer/BOXEN.md)","OUT:2624":"{i:id}{i:5}{s:\"Schaduw k\"}  (tools/claude-maze/levels/05_wired/s0_opzet.js)","OUT:3964":"{i:id}  (tools/wired-lab/scans/DAM_TODO_POSTITS.md)","OUT:2730":"{s:\"gender\"}{s:\"figureString\"}  (Logger/core/parsers.js)","OUT:998":"{i:gid}  (../../../.claude/projects/c--Users-prepa-OneDrive-Bureaublad-gheloo-main/memory/reference_debug_browser_launch.md)","OUT:2991":"{i:group}{b:false}  (tools/claude-maze/labo/groep_stijl.js)","OUT:3336":"{i:id}  (../../../.claude/projects/c--Users-prepa-OneDrive-Bureaublad-gheloo-main/memory/reference_leet_build_limits.md)","OUT:2248":"{i:id}{s:\":w=0,Yl=OX,OYl\"}  (../../../.claude/projects/c--Users-prepa-OneDrive-Bureaublad-gheloo-main/memory/reference_leet_build_limits.md)","OUT:1314":"{s:\"text\"}{i:bubbleStyle}  (Logger/core/parsers.js)","OUT:1543":"{s:\"recipientName\"}{s:\"text\"}{i:bubbleStyle}  (Logger/core/parsers.js)","OUT:3320":"{i:${x}}{i:${y}}  (tools/lms/botsmeet.js)","OUT:2080":"{i:danceId}  (Logger/core/parsers.js)","OUT:381":"{s:\"replaceg\"}  (Logger/extensions/exploits/rare-item-scanner.js)","OUT:1990":"{i:${D}}  (tools/wired-lab/leer/onbekend/lab2b/c3.js)","IN:2703":"{s:\"g\"}{i:-1}{b:200}{i:0}  (Logger/extensions/rooms/ai-architect.js)","OUT:369":"{i:anyBoxId}{i:mode}  (Logger/extensions/rooms/ai-architect.js)","OUT:403":"{i:${ids.H}}{b:false}{i:21}{i:17}{i:1}{i:1}{b:true}{b:false}{b:false}{b:false}  (tools/wired-lab/leer/onbekend/lab2/ta1.js)","OUT:414":"{i:0}{i:id}{i:123}{s:\"roundwantj1100\"}  (tools/claude-maze/thema/magicrun/live/bouw/_undo.js)","OUT:358":"{i:id}{i:length}mapvivjoin{s:\"\"}{i:0}{i:0}{i:0}{i:0}{i:0}  (tools/claude-maze/eigen/eventplaneet/live/physics_add.js)","OUT:99":"{i:${ids.bb_counter}}{i:1}  (tools/wired-lab/leer/onbekend/lab4/c0.js)","OUT:372":"{i:kind}{i:ref}  (tools/claude-maze/kit/lab.js)","OUT:417":"{i:id}{s:nameScorebord}{i:vid}{s:colUsers}{s:colScore}{i:type0}{i:sort0}{i:limit}{b:inRoom}  (tools/claude-maze/thema/_insp.js)","OUT:365":"{i:${k}}  (tools/claude-maze/labo/blok2/tl8_1.js)","OUT:355":"{i:__MIXc31hit16hit}  (tools/claude-maze/levels/02_wired/t7_spam.js)","OUT:2456":"{i:5}  (tools/claude-maze/levels/03_wired/macro.js)","OUT:249":"{s:\"cat\"}{s:\"q\"}  (tools/claude-maze/onderzoek/decor/navzoek.js)","OUT:168":"{i:nid}{s:\"loc\"}  (tools/claude-maze/onderzoek/live/t_muur.js)","OUT:2064":"{i:1}{i:${ID[n]}}  (tools/wired-lab/leer/onbekend/lab2c/t.js)","OUT:431":"{i:${n==='Claude3'?i2:i3}}  (tools/wired-lab/leer/onbekend/rest/tb_rights.js)","OUT:1648":"{i:1}{i:2}{s:\"#FF0000\"}{i:100}{b:true}  (tools/ruimteschip/metingen/lab2/rb.js)","OUT:248":"{i:id}{i:x1}{i:y1}{i:0}  (tools/video-anim/motorrace/live/poseP.js)","OUT:366":"{i:id}{i:2}{i:1}{i:10}{s:\"clwf_var_uservrdv\"}{i:0}  (tools/wired-lab/prophunt/rad15.js)","OUT:399":"{s:\"undo\"}  (tools/wired-lab/ktest.js)","OUT:1533":"{i:${D}}  (tools/wired-lab/leer/onbekend/lab2b/c3.js)","OUT:2085":"{s:\"zzmute roep\"}{i:0}  (tools/wired-lab/leer/onbekend/rest/tb_mute.js)","OUT:1258":"{s:\"-id 24 26 0\"}  (tools/wired-lab/leer/onbekend/rest/tb_rights.js)","OUT:3456":"{i:2}{i:${nw}}  (tools/wired-lab/leer/onbekend/rest/tb_rights.js)","OUT:875":"{s:\"plan\"}{i:28}{i:63}{i:0}{i:0}{i:0}{i:-1}  (tools/wired-lab/prophunt/newlobby.js)"};
  function sampleVal(t, n) {
    n = (n || '').toLowerCase();
    if (t === 's') return /figure|look/.test(n) ? 'hr-115-42.hd-180-1.ch-215-66' : /gender/.test(n) ? 'M' : /name/.test(n) ? 'Claude' : /mode|type|code/.test(n) ? 'NORMAL' : 'tekst';
    if (t === 'b') return false;
    if (/^(x|y)$|^[xy]$/.test(n)) return 5;
    if (/id$|^id/.test(n)) return 12345;
    if (/count|amount|length|size/.test(n)) return 1;
    return 0;
  }
  // structure -> {plain: '{i:userId}...', sample: tokens[]} (repeated blocks shown once)
  function structInfo(list) {
    let plain = '', toks = [];
    (function walk(l) {
      for (const x of l) {
        if (typeof x === 'object') {
          if (x.l) { plain += '[' + x.l + ' \u00d7 '; walk(x.f); plain += ']'; }
          else walk(x.f);
          continue;
        }
        const t = x.split(':')[0], rest = x.slice(2), cnt = /#$/.test(rest), n = rest.replace(/#$/, '');
        plain += '{' + t + ':' + (n || '?') + '}';
        const tt = t === '?' ? 'i' : t;
        toks.push({ t: tt, v: cnt ? 1 : sampleVal(tt, n), unk: t === '?' });
      }
    })(list);
    return { plain, toks };
  }
  // Semantische betekenis per veld: is het een naam, id, look, kleur, ...?
  function fieldLabel(nm, t) {
    const n = (nm || '').toLowerCase();
    const R = [
      [/^(room|flat)id$|roomid|flatid/, 'kamer-id'],
      [/(user|owner|player|web|target|sender|recipient|buddy|friend|requested)id$|^userid$|^id$/, 'gebruiker-id'],
      [/username|^name$|playername|buddyname|friendname/, 'gebruikersnaam'],
      [/(offer|article)id|productoffer/, 'aanbieding-id (catalogus)'],
      [/pageid|catalogpage/, 'catalogus-pagina-id'],
      [/(furni|item|object|stuff|furniture)id|itemids?$/, 'furni-id'],
      [/(group|guild)id/, 'groep-id'],
      [/botid/, 'bot-id'],
      [/petid/, 'huisdier-id'],
      [/(photo|camera)id/, 'foto-id'],
      [/(disk|song)id/, 'muziek-id'],
      [/(quest|mission)id/, 'quest-id'],
      [/badgecode|(badge)(code|id)/, 'badge-code'],
      [/figurestring|figure|^look$/, 'look (figuurstring)'],
      [/motto/, 'motto-tekst'],
      [/gender|sex/, 'geslacht (M/V)'],
      [/colou?r/, 'kleur-id'],
      [/password|pass$/, 'wachtwoord'],
      [/message|text|msg|chat|comment|content/, 'tekst'],
      [/^x$|^y$|coordx|coordy|tilex|tiley/, 'tegel-coördinaat'],
      [/^z$|height|altitude/, 'hoogte/z'],
      [/direction|dir$|rotation/, 'richting (0-7)'],
      [/url|link/, 'url'],
      [/time|date|timestamp|duration|seconds|minutes/, 'tijd'],
      [/^(mode|type|category|style|state|tab|choice|option)$|category$|statetype/, 'keuze (modus)'],
      [/amount|quantity|count|qty|number|total|price|credits|cost|points|limit|index|slot|level|gesture|effect/, 'getal/aantal'],
    ];
    for (const [re, lab] of R) if (re.test(n)) return { l: lab, s: 'naam' };
    const byT = { b: 'ja/nee', s: 'tekst', i: 'getal', h: 'getal', l: 'getal', d: 'kommagetal', f: 'kommagetal', y: 'byte', '?': 'getal (vermoedelijk)' };
    return { l: byT[t] || 'onbekend', s: 'type' };
  }
  const TYPENL = { i: 'int', s: 'string', b: 'bool', h: 'short', l: 'long', d: 'double', f: 'float', y: 'byte', '?': '?' };
  function fieldTable(list) {
    const rows = [];
    (function walk(l, depth) {
      for (const x of l) {
        if (typeof x === 'object') {
          if (x.l) { rows.push('<tr><td colspan="3" style="color:#f5b041">' + '&nbsp;'.repeat(depth * 3) + '[blok herhaald ' + esc(String(x.l)) + ' &times;]</td></tr>'); walk(x.f, depth + 1); }
          else walk(x.f, depth);
          continue;
        }
        const t = x.split(':')[0]; let n = x.slice(2).replace(/#$/, '');
        if (/^-?\d+$/.test(n)) n = ''; // junk numeric "name" from a call-site literal
        const L = fieldLabel(n, t);
        rows.push('<tr><td style="padding-right:8px">' + '&nbsp;'.repeat(depth * 3) + (n ? esc(n) : '<span style="color:#5c5e6b">(geen naam)</span>') +
          '</td><td style="color:#5c5e6b;padding-right:8px">' + (TYPENL[t] || t) +
          '</td><td style="color:' + (L.s === 'naam' ? '#A6B0FF' : '#82849a') + '">' + esc(L.l) + '</td></tr>');
      }
    })(list, 0);
    return rows.length ? '<table style="border-collapse:collapse;font-size:11px;margin:2px 0 4px">' + rows.join('') + '</table>' : '';
  }
  function toBytes(id, toks) {
    const enc = new TextEncoder(), parts = [];
    for (const k of toks) {
      if (k.t === 's') { const b = enc.encode(String(k.v)); parts.push([b.length >> 8, b.length & 255].concat(Array.from(b))); }
      else if (k.t === 'b' || k.t === 'y') parts.push([k.v ? 1 : 0]);
      else if (k.t === 'h') parts.push([(k.v >> 8) & 255, k.v & 255]);
      else if (k.t === 'l' || k.t === 'd') parts.push([0, 0, 0, 0, (k.v >>> 24) & 255, (k.v >> 16) & 255, (k.v >> 8) & 255, k.v & 255]);
      else parts.push([(k.v >>> 24) & 255, (k.v >> 16) & 255, (k.v >> 8) & 255, k.v & 255]);
    }
    const body = [].concat.apply([], parts), len = body.length + 2;
    const hx = a => a.map(b => (b < 16 ? '0' : '') + b.toString(16)).join(' ');
    return { len: [(len >>> 24) & 255, (len >> 16) & 255, (len >> 8) & 255, len & 255], head: [(id >> 8) & 255, id & 255], parts, hx };
  }
  // ---------- unknown-header catcher (2026-12-18) ----------
  // Every packet whose header the client does not know (not in core/packet-db.js) is kept in
  // localStorage, so server-only packets show up here under "Server" once they are ever sent.
  const SRV_KEY = '__ghk_pkt_server';
  const KNOWN = new Set(["IN:1","IN:4","IN:634","IN:1625","IN:1746","IN:2527","IN:2621"]);
  ['IN', 'OUT'].forEach(function(d) { Object.keys(window.PacketDB && window.PacketDB[d] || {}).forEach(function(id) { KNOWN.add(d + ':' + id); }); });
  ["IN:431","IN:432","IN:433","IN:434","IN:435","IN:436","IN:1000","IN:4000","OUT:439","OUT:440","OUT:441","OUT:442","OUT:443","OUT:444","OUT:445","OUT:446","OUT:447","OUT:448","OUT:449","OUT:450"].forEach(function(k) { KNOWN.delete(k); }); // named there, but not in the client
  let SRV = {};
  try { SRV = JSON.parse(localStorage.getItem(SRV_KEY) || '{}'); } catch (e) {}
  // bytes -> {i:..}{s:".."} guess (strings when a sane u16 length + printable text follows)
  function guessExpr(u) {
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength); let p = 6, o = '';
    const pr = function(c) { return (c >= 32 && c < 127) || c >= 0xc2; };
    while (p < u.length) {
      const r = u.length - p;
      if (r >= 3) {
        const L = dv.getUint16(p);
        if (L >= 1 && p + 2 + L <= u.length) {
          let ok = true; for (let k = 0; k < L; k++) if (!pr(u[p + 2 + k])) { ok = false; break; }
          if (ok) { o += '{s:' + JSON.stringify(new TextDecoder().decode(u.subarray(p + 2, p + 2 + L))) + '}'; p += 2 + L; continue; }
        }
      }
      if (r >= 4) { o += '{i:' + dv.getInt32(p) + '}'; p += 4; continue; }
      if (r >= 2) { o += '{h:' + dv.getInt16(p) + '}'; p += 2; continue; }
      o += '{b:' + (u[p] ? 'true' : 'false') + '}'; p++;
    }
    return o;
  }
  let srvSaveT = 0;
  (function hookSrv() {
    if (!window.PacketStore || !window.PacketStore.subscribe) return setTimeout(hookSrv, 1000);
    window.PacketStore.subscribe(function(p) {
      if (!p || !p.raw || p.raw.byteLength < 6 || p.header == null) return;
      const key = p.direction + ':' + p.header;
      if (KNOWN.has(key)) return;
      const now = Date.now(); let e = SRV[key];
      if (!e) {
        const u = new Uint8Array(p.raw.slice(0, Math.min(p.raw.byteLength, 1500)));
        let ex = guessExpr(u); if (ex.length > 700) ex = ex.slice(0, 700) + ' \u2026';
        e = SRV[key] = { n: 0, first: now, ex: ex, len: p.raw.byteLength };
      }
      e.n++; e.last = now;
      clearTimeout(srvSaveT); srvSaveT = setTimeout(function() { try { localStorage.setItem(SRV_KEY, JSON.stringify(SRV)); } catch (err) {} }, 2000);
    });
  })();
  function srvRows() {
    return Object.keys(SRV).map(function(key) {
      const d = key.split(':')[0], id = +key.split(':')[1], e = SRV[key];
      return { d: d, id: id, c: 'ONBEKEND', k: null, p: null, srv: e, s: 'Onbekend #' + id, desc: '', hay: (id + ' onbekend server').toLowerCase() };
    });
  }

  const rowsOf = function(data) { return data.map(function(r) {
    const o = { d: r[0], id: r[1], c: r[2], k: r[3], p: r[4], add: r[5] === 1, old: r[5] === 2 };
    o.desc = DESC[r[0] + ':' + r[1]] || '';
    o.mod = MOD_RE.test(o.c) && !/^SCR_/.test(o.c);
    o.hid = !o.k || (o.d === 'OUT' && HIDDEN_OUT.has(o.c));
    // Show the name the Packet Logger/Sender use (pkt.js) first, so it matches what you
    // see while logging; fall back to the client class, then the CONST.
    o.s = shortOf(o.p && !/^_-/.test(o.p) ? o.p : null, o.d) || shortOf(o.k, o.d) || o.c;
    o.hay = (o.id + ' ' + o.c + ' ' + (o.k || '') + ' ' + (o.p || '') + ' ' + o.s + ' ' + o.desc).toLowerCase();
    return o;
  }); };

  // Token → G-Earth text, same notation the Packet Logger shows.
  function tokPlain(t) {
    if (t.t === 'i') return '{i:' + t.v + '}';
    if (t.t === 's') return '{s:"' + t.v + '"}';
    if (t.t === 'b') return '{b:' + t.v + '}';
    if (t.t === 'x') return '{x:' + t.v + '}';
    return '{' + t.t + ':' + t.v + '}';
  }

  const UITLEG =
    '<div class="__pdb_h">Wat is een packet?</div>' +
    '<p>Leet praat met de server via een WebSocket. Elk bericht is een <b>packet</b>.</p>' +
    '<ul>' +
      '<li><b class="__pdb_out">OUT</b> = jij &rarr; server (<i>composer</i>), bv. PlaceObject, Chat.</li>' +
      '<li><b class="__pdb_in">IN</b> = server &rarr; jij (<i>event</i>), bv. ObjectAdd, ChatMessage.</li>' +
      '<li><b>Header</b> = het getal dat zegt welk packet het is (1258 = PlaceObject).</li>' +
    '</ul>' +
    '<div class="__pdb_h">Opbouw op de draad</div>' +
    '<pre>[4 bytes lengte][2 bytes header][payload ...]</pre>' +
    '<p>Payload = velden achter elkaar, zonder namen:</p>' +
    '<ul>' +
      '<li><code>int</code> 4 bytes &middot; <code>short</code> 2 &middot; <code>bool</code> 1 &middot; <code>long</code> 8</li>' +
      '<li><code>string</code> = 2 bytes lengte + tekst</li>' +
    '</ul>' +
    '<p>De volgorde van de velden staat niet in het packet zelf: die moet je kennen (parser) of raden (logger-heuristiek).</p>' +
    '<div class="__pdb_h">Zo ziet het eruit in de Packet Logger</div>' +
    '<p>G-Earth-notatie, 1 blokje per veld:</p>' +
    '<pre>{i:123}      int\n{s:"tekst"}  string\n{b:true}     bool\n{x:0a1b}     rest als hex (onbekend)</pre>' +
    '<p>Voorbeelden (uit de eigen code van de extensie):</p>' +
    '<pre>{out:Chat}{s:"hallo"}{i:0}\n  &rarr; Chat, tekst "hallo", bubbelstijl 0\n\n' +
    '{out:GetExtendedProfile}{i:3252075}{b:false}\n  &rarr; profiel van gebruiker-id 3252075 opvragen\n\n' +
    '{out:UpdateFigureData}{s:"M"}{s:"hr-115-42.hd-180-1..."}\n  &rarr; geslacht + look-string</pre>' +
    '<p>In het geheugen (<code>window.PacketStore.packets</code>, laatste 300) is elk packet:</p>' +
    '<pre>{ header: 1314, name: "Chat", direction: "OUT",\n  timestamp: 1765000000000,\n  raw: ArrayBuffer,   // volledige bytes incl. 6-byte kop\n  parsed: {...} | null }</pre>' +
    '<div class="__pdb_h">Kolommen in deze database</div>' +
    '<ul>' +
      '<li><b>CONST</b> = naam in de client (OutgoingHeader / IncomingHeader).</li>' +
      '<li><b>Klasse</b> = composer/event in de client. <i>Geen klasse</i> = header bestaat, maar deze build verstuurt/verwerkt hem niet.</li>' +
      '<li><b>NIEUW</b> = stond niet in core/pkt.js: Logger en Sender tonen er dan geen naam bij.</li>' +
      '<li><b>SERVER</b> = header die de client niet kent, automatisch gevangen toen de server hem stuurde (knop Server).</li>' +
      '<li>Klik op een blok (opbouw, voorbeeld, hex) = kopi&euml;ren.</li>' +
    '</ul>' +
    '<div class="__pdb_h">Is dit alles?</div>' +
    '<p>Dit zijn alle 809 packets die <b>deze client-build</b> kent. Packets die alleen op de server bestaan, of uit oudere/nieuwere builds, staan hier niet in en zijn van buitenaf niet te vinden.</p>';

  function build() {
    const css = document.createElement('style');
    css.textContent = [
      '#__pdb{position:fixed;top:60px;left:60px;width:640px;z-index:1000;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px}',
      '#__pdb *{box-sizing:border-box}',
      '.__pdb_card{display:flex;flex-direction:column;background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb}',
      '.__pdb_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move;user-select:none}',
      '.__pdb_eyebrow{font:700 9px/1 monospace;letter-spacing:1.5px;color:#6C7CFF;text-transform:uppercase}',
      '.__pdb_title{font:600 13px system-ui;color:#eceefb;flex:1}',
      '.__pdb_count{font:10px monospace;color:#5c5e6b}',
      '.__pdb_close{cursor:pointer;color:#5c5e6b;font-size:16px;line-height:1;padding:2px 6px}',
      '.__pdb_close:hover{color:#eceefb}',
      '.__pdb_toolbar{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,0.06)}',
      '.__pdb_search{flex:1;background:#0A0B10;border:1px solid #23252f;border-radius:8px;color:#eceefb;padding:5px 9px;font:11px monospace;outline:none}',
      '.__pdb_search:focus{border-color:#6C7CFF}',
      '.__pdb_btn{background:#1c1e2a;color:#82849a;border:1px solid #23252f;border-radius:8px;font-size:9px;padding:4px 8px;cursor:pointer;min-width:38px;text-align:center}',
      '.__pdb_btn:hover{color:#eceefb}',
      '.__pdb_btn.on{background:rgba(108,124,255,0.16);color:#A6B0FF;border-color:#6C7CFF}',
      '.__pdb_body{display:flex;height:400px;overflow:hidden}',
      '#__pdb_list{width:230px;flex-shrink:0;overflow:auto;border-right:1px solid rgba(255,255,255,0.06)}',
      '#__pdb_detail{flex:1;overflow:auto;background:#0A0B10;padding:10px 14px;user-select:text}',
      '.__pdb_row{display:flex;align-items:center;gap:6px;padding:5px 8px;cursor:pointer;border-bottom:1px solid rgba(255,255,255,0.04);border-left:2px solid transparent}',
      '.__pdb_row:hover{background:rgba(255,255,255,0.04)}',
      '.__pdb_row.sel{background:rgba(108,124,255,0.12);border-left-color:#6C7CFF}',
      '.__pdb_rid{font:10px monospace;color:#5c5e6b;width:34px;text-align:right;flex-shrink:0}',
      '.__pdb_rtext{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center}',
      '.__pdb_rname{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}',
      '.__pdb_rdesc{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:9px;color:#6b6e7e}',
      '.__pdb_tag{font:700 8px monospace;padding:1px 4px;border-radius:4px;flex-shrink:0}',
      '.__pdb_tag.in,.__pdb_in{color:#2ecc71}.__pdb_tag.out,.__pdb_out{color:#5b9cf6}',
      '.__pdb_tag.in{background:rgba(46,204,113,0.12)}.__pdb_tag.out{background:rgba(91,156,246,0.12)}',
      '.__pdb_tag.new{color:#f5b041;background:rgba(245,176,65,0.12)}',
      '.__pdb_tag.dead{color:#82849a;background:rgba(255,255,255,0.06)}',
      '.__pdb_tag.mod{color:#c792ff;background:rgba(199,146,255,0.14)}',
      '.__pdb_tag.hid{color:#ff5c66;background:rgba(224,48,58,0.16)}',
      '.__pdb_empty{padding:30px;text-align:center;font-size:11px;color:#5c5e6b}',
      '.__pdb_more{padding:8px;text-align:center;font-size:10px;color:#5c5e6b}',
      '.__pdb_big{font:600 15px system-ui;margin-bottom:2px;word-break:break-all}',
      '.__pdb_sub{font:10px monospace;color:#5c5e6b;margin-bottom:10px}',
      '.__pdb_desc{font:12px system-ui;color:#c4c6d6;margin-bottom:6px}',
      '.__pdb_chips{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}',
      '.__pdb_goto{cursor:pointer;font-size:10px;padding:2px 7px;border-radius:10px;background:rgba(166,176,255,0.12);border:1px solid rgba(166,176,255,0.3);color:#A6B0FF;white-space:nowrap}',
      '.__pdb_goto:hover{background:rgba(166,176,255,0.25)}',
      '.__pdb_goto b{color:#fff;font-family:monospace}',
      '.__pdb_tbl{border-collapse:collapse;width:100%;font-size:11px;margin-bottom:10px}',
      '.__pdb_tbl td{padding:3px 0;vertical-align:top}',
      '.__pdb_tbl td:first-child{color:#5c5e6b;width:90px;font:10px monospace;padding-right:8px}',
      '.__pdb_tbl td:last-child{font-family:monospace;word-break:break-all}',
      '.__pdb_h{font-size:9px;text-transform:uppercase;letter-spacing:1px;color:#6C7CFF;font-weight:700;margin:12px 0 6px}',
      '#__pdb_detail p{margin:4px 0;color:#c4c6d6;line-height:1.5}',
      '#__pdb_detail ul{margin:4px 0;padding-left:18px;color:#c4c6d6;line-height:1.5}',
      '#__pdb_detail pre{cursor:copy;position:relative}#__pdb_detail pre:hover{border-color:rgba(166,176,255,0.45)!important}#__pdb_detail pre.__pdb_cp::after{content:"Gekopieerd";position:absolute;top:4px;right:6px;font:bold 9px sans-serif;color:#3ddc84}',
      '#__pdb_detail pre{margin:4px 0;padding:7px 9px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.05);border-radius:6px;font:10px/1.55 monospace;color:#c4c6d6;white-space:pre-wrap;word-break:break-all}',
      '#__pdb_detail code{font:10px monospace;color:#A6B0FF}',
      '.__pdb_acts{display:flex;gap:6px;margin:8px 0}',
    ].join('');
    document.head.appendChild(css);

    const panel = document.createElement('div');
    panel.id = '__pdb';
    panel.innerHTML =
      '<div class="__pdb_card">' +
        '<div class="__pdb_hdr" id="__pdb_hdr">' +
          '<span class="__pdb_eyebrow">Gheloo</span>' +
          '<span class="__pdb_title">Packet Database</span>' +
          '<span class="__pdb_count" id="__pdb_count"></span>' +
          '<span class="__pdb_close" id="__pdb_x">&times;</span>' +
        '</div>' +
        '<div class="__pdb_toolbar">' +
          '<input id="__pdb_q" class="__pdb_search" placeholder="Zoek op id, naam of klasse (bv. 1258, place, chat)" spellcheck="false" />' +
          '<button id="__pdb_all" class="__pdb_btn on">Alles</button>' +
          '<button id="__pdb_out" class="__pdb_btn">OUT</button>' +
          '<button id="__pdb_in"  class="__pdb_btn">IN</button>' +
          '<button id="__pdb_new" class="__pdb_btn" title="Alleen packets die niet in pkt.js stonden">Nieuw</button>' +
          '<button id="__pdb_mod" class="__pdb_btn" title="Moderatie, staff, sancties, meldingen, chatlogs">Mod</button>' +
          '<button id="__pdb_hid" class="__pdb_btn" title="Packets die de client nooit zelf verstuurt of zonder klasse">Verborgen</button>' +
          '<button id="__pdb_srv" class="__pdb_btn" title="Packets die de client niet kent: alleen de server stuurt ze (automatisch gevangen)">Server</button>' +
          '<button id="__pdb_help" class="__pdb_btn">Uitleg</button>' +
        '</div>' +
        '<div class="__pdb_body">' +
          '<div id="__pdb_list"></div>' +
          '<div id="__pdb_detail"></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(panel);
    panel.style.display = 'none';

    if (window.__ghk_makeDraggable) {
      window.__ghk_makeDraggable(panel, panel.querySelector('#__pdb_hdr'), '__ghk_pdb_pos', function(e) {
        return ['BUTTON', 'INPUT'].indexOf(e.target.tagName) >= 0 || e.target.id === '__pdb_x';
      });
    }
    panel.querySelector('#__pdb_x').addEventListener('click', function() { panel.style.display = 'none'; });

    const q = panel.querySelector('#__pdb_q');
    const listEl = panel.querySelector('#__pdb_list');
    const detailEl = panel.querySelector('#__pdb_detail');
    // click a block (structure, example, hex, logged packet) = copy it
    detailEl.addEventListener('click', function(ev) {
      const goEarly = ev.target.closest && ev.target.closest('[data-goto]');
      if (goEarly) { selectByKey(goEarly.getAttribute('data-goto')); return; }
      const pre = ev.target.closest && ev.target.closest('pre'); if (!pre || !detailEl.contains(pre)) return;
      if (String(window.getSelection && window.getSelection()).length) return;   // user is selecting text
      const txt = pre.getAttribute('data-copy') || pre.innerText.trim();
      const done = function() { pre.classList.add('__pdb_cp'); setTimeout(function() { pre.classList.remove('__pdb_cp'); }, 900); };
      try { navigator.clipboard.writeText(txt).then(done, function() { fallback(); }); } catch (e) { fallback(); }
      function fallback() { const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (e) {} t.remove(); }
    });
    const countEl = panel.querySelector('#__pdb_count');
    const btn = {
      all: panel.querySelector('#__pdb_all'), out: panel.querySelector('#__pdb_out'),
      in: panel.querySelector('#__pdb_in'), nw: panel.querySelector('#__pdb_new'),
      help: panel.querySelector('#__pdb_help'),
      mod: panel.querySelector('#__pdb_mod'), hid: panel.querySelector('#__pdb_hid'), srv: panel.querySelector('#__pdb_srv'),
    };
    let catFilter = null;   // null | 'mod' | 'hid' | 'srv'

    let dirFilter = null;   // null | 'OUT' | 'IN'
    let onlyNew = false;
    let selKey = null;
    let shown = [];
    const LIMIT = 400;

    function filtered() {
      const terms = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      return ROWS.concat(srvRows()).filter(function(r) {
        if (dirFilter && r.d !== dirFilter) return false;
        if (onlyNew && r.p) return false;
        if (catFilter === 'mod' && !r.mod) return false;
        if (catFilter === 'hid' && !r.hid) return false;
        if (catFilter === 'srv' && !r.srv) return false;
        if (onlyNew && r.srv) return false;
        for (let i = 0; i < terms.length; i++) {
          const t = terms[i];
          if (/^-?\d+$/.test(t)) { if (String(r.id) !== t && r.hay.indexOf(t) < 0) return false; }
          else if (r.hay.indexOf(t) < 0) return false;
        }
        return true;
      }).sort(function(a, b) {
        // exact id match first, then by id
        const t = q.value.trim();
        const ea = String(a.id) === t, eb = String(b.id) === t;
        if (ea !== eb) return ea ? -1 : 1;
        return a.id - b.id || (a.d < b.d ? -1 : 1);
      });
    }

    // jump to a packet by key (dir:id), even if filtered out: clear search/filters first
    function selectByKey(key) {
      const parts = key.split(':');
      const r = ROWS.concat(srvRows()).find(function(x) { return x.d === parts[0] && String(x.id) === parts[1]; });
      if (!r) return;
      q.value = ''; dirFilter = null; onlyNew = false; catFilter = null;
      btn.all.classList.add('on'); btn.out.classList.remove('on'); btn.in.classList.remove('on');
      btn.nw.classList.remove('on'); btn.mod.classList.remove('on'); btn.hid.classList.remove('on'); btn.srv.classList.remove('on');
      selKey = key; renderList();
      const row = listEl.querySelector('.__pdb_row[data-k="' + key + '"]');
      if (row) row.scrollIntoView({ block: 'center' });
      renderDetail(r);
    }
    function renderList() {
      shown = filtered();
      countEl.textContent = shown.length + ' / ' + (ROWS.length + Object.keys(SRV).length);
      if (!shown.length) { listEl.innerHTML = '<div class="__pdb_empty">Niets gevonden</div>'; return; }
      let h = '';
      const n = Math.min(shown.length, LIMIT);
      for (let i = 0; i < n; i++) {
        const r = shown[i];
        const key = r.d + ':' + r.id;
        h += '<div class="__pdb_row' + (key === selKey ? ' sel' : '') + '" data-k="' + key + '">' +
          '<span class="__pdb_rid">' + r.id + '</span>' +
          '<span class="__pdb_tag ' + r.d.toLowerCase() + '">' + r.d + '</span>' +
          '<span class="__pdb_rtext"><span class="__pdb_rname" title="' + esc(r.k || r.c) + '">' + esc(r.s) + '</span>' +
          (r.desc ? '<span class="__pdb_rdesc">' + esc(r.desc) + '</span>' : '') + '</span>' +
          (r.mod ? '<span class="__pdb_tag mod">MOD</span>' : '') +
          (r.hid ? '<span class="__pdb_tag hid">VERBORGEN</span>' : '') +
          (r.srv ? '<span class="__pdb_tag dead">SERVER</span>' : !r.p ? '<span class="__pdb_tag new">NIEUW</span>' : '') +
        '</div>';
      }
      if (shown.length > LIMIT) h += '<div class="__pdb_more">+' + (shown.length - LIMIT) + ' meer — zoek specifieker</div>';
      listEl.innerHTML = h;
    }

    function lastLogged(r) {
      const store = window.PacketStore && window.PacketStore.packets;
      if (!store) return null;
      for (let i = store.length - 1; i >= 0; i--) {
        const p = store[i];
        if (p.header === r.id && p.direction === r.d) return p;
      }
      return null;
    }

    function decodeTokens(p) {
      try {
        if (window.decodeWithParser && p.name) {
          const t = window.decodeWithParser(p.name, p.direction, p.raw);
          if (t) return t;
        }
        if (window.__hbl_decode) return window.__hbl_decode(p.raw);
      } catch (_) {}
      return null;
    }

    function nameFor(dir, id) {
      const row = ROWS.find(function(x) { return x.d === dir && x.id === id; });
      return row ? row.s : '#' + id;
    }
    function gotoChips(keys) {
      return keys.map(function(k) {
        const d = k.split(':')[0], id = +k.split(':')[1];
        return '<span class="__pdb_goto" data-goto="' + k + '"><b>' + id + '</b> ' + esc(nameFor(d, id)) + '</span>';
      }).join('');
    }
    function renderDetail(r) {
      const dirTxt = r.d === 'OUT' ? 'OUT — jij &rarr; server (composer)' : 'IN — server &rarr; jij (event)';
      let status;
      if (r.srv) status = '<span class="__pdb_tag dead">ALLEEN SERVER</span> de client kent deze header niet; ' + r.srv.n + '\u00d7 gezien, eerst ' + new Date(r.srv.first).toLocaleString();
      else if (r.old) status = '<span class="__pdb_tag dead">NIET MEER IN CLIENT</span> de huidige client kent deze header niet meer';
      else if (r.add) status = '<span class="__pdb_tag new">TOEGEVOEGD</span> zat in de client maar ontbrak hier (2026-12-18); klassenaam afgeleid van de CONST' + (r.p ? '' : ' — Logger/Sender tonen geen naam');
      else if (!r.k) status = '<span class="__pdb_tag dead">GEEN KLASSE</span> header bestaat, maar deze client-build verstuurt/verwerkt hem niet';
      else if (!r.p) status = '<span class="__pdb_tag new">NIEUW</span> stond niet in pkt.js — Logger/Sender tonen geen naam';
      else if (/^_-/.test(r.p)) status = 'was naamloos in pkt.js (<code>' + esc(r.p) + '</code>), nu benoemd';
      else status = 'bekend in pkt.js';

      let h =
        '<div class="__pdb_big">' + esc(r.s) + '</div>' +
        (r.desc ? '<div class="__pdb_desc">' + esc(r.desc) + '</div>' : '') +
        '<div class="__pdb_sub"><span class="__pdb_' + r.d.toLowerCase() + '">' + r.d + '</span> &middot; header ' + r.id + '</div>' +
        '<table class="__pdb_tbl">' +
          '<tr><td>Header</td><td>' + r.id + '</td></tr>' +
          '<tr><td>Richting</td><td>' + dirTxt + '</td></tr>' +
          '<tr><td>CONST</td><td>' + esc(r.c) + '</td></tr>' +
          '<tr><td>Klasse</td><td>' + (r.k ? esc(r.k) : '<i>geen</i>') + '</td></tr>' +
          '<tr><td>pkt.js</td><td>' + (r.p ? esc(r.p) : '<i>ontbrak</i>') + '</td></tr>' +
          '<tr><td>Status</td><td style="font-family:inherit">' + status + '</td></tr>' +
          (r.mod ? '<tr><td>Categorie</td><td style="font-family:inherit"><span class="__pdb_tag mod">MOD</span> moderatie / staff (server weigert zonder rechten)</td></tr>' : '') +
          (r.hid && r.k ? '<tr><td>Verborgen</td><td style="font-family:inherit"><span class="__pdb_tag hid">VERBORGEN</span> de client maakt dit packet nergens aan: alleen te versturen via de Sender</td></tr>' : '') +
        '</table>' +
        '<div class="__pdb_acts">' +
          '<button class="__pdb_btn" data-act="copy">Kopieer header</button>' +
          (r.d === 'OUT' && window.__snd_fill ? '<button class="__pdb_btn" data-act="sender">Open in Sender</button>' : '') +
        '</div>';

      const st = STRUCT[r.d + ':' + r.id];
      const pre = (r.d === 'OUT' ? '{out:' : '{in:') + esc(r.s) + '}';
      const real = REAL[r.d + ':' + r.id] || (r.srv ? [r.srv.ex, r.srv.len] : null);
      if (real) h += '<div class="__pdb_h">Echt voorbeeld (live gevangen)</div><pre>' + pre + esc(real[0]) + '</pre><p style="color:#5c5e6b;font-size:10px">Zo stuurde de server/client hem echt (' + real[1] + ' bytes), live gevangen.</p>';
      h += '<div class="__pdb_h">Opbouw (velden)</div>';
      if (st && st.length) {
        const si = structInfo(st);
        h += '<pre>' + pre + esc(si.plain) + '</pre>';
        h += '<p style="color:#5c5e6b;font-size:10px">' + (r.d === 'IN' ? 'Uit de parser van de client: namen en types zijn exact.' : 'Uit de client-composer + plekken die hem maken: <code>?</code> = type niet af te leiden (meestal int).') + ' <code>[n &times; ...]</code> = blok dat herhaald wordt, het getal ervoor is het aantal.</p>';
        const ft = fieldTable(st);
        if (ft) h += '<div class="__pdb_h">Wat is elk veld</div>' + ft + '<p style="color:#5c5e6b;font-size:10px"><span style="color:#A6B0FF">blauw</span> = betekenis uit de veldnaam; <span style="color:#82849a">grijs</span> = alleen uit het type afgeleid.</p>';
        h += '<div class="__pdb_h">Volledig voorbeeld</div>';
        h += '<pre>' + pre + esc(si.toks.map(tokPlain).join('')) + '</pre>';
        const b = toBytes(r.id, si.toks);
        h += '<div class="__pdb_h">Zo gaat hij over de draad (hex)</div>';
        h += '<pre data-copy="' + b.hx([].concat(b.len, b.head, [].concat.apply([], b.parts))) + '"><span style="color:#5c5e6b">' + b.hx(b.len) + '</span>  <span style="color:#5c5e6b">lengte ' + ((b.len[2] << 8) + b.len[3]) + '</span>\n' +
             '<span style="color:#f5b041">' + b.hx(b.head) + '</span>        <span style="color:#5c5e6b">header ' + r.id + '</span>\n' +
             b.parts.map(function(pt, i) { const k = si.toks[i]; return '<span style="color:#A6B0FF">' + b.hx(pt) + '</span>  <span style="color:#5c5e6b">' + k.t + ' = ' + esc(JSON.stringify(k.v)) + '</span>'; }).join('\n') + '</pre>';
      } else if (st) {
        h += '<pre>' + pre + '</pre><p style="color:#5c5e6b">Geen velden: alleen de header.</p>';
        const b = toBytes(r.id, []);
        h += '<pre>' + b.hx(b.len) + ' ' + b.hx(b.head) + '</pre>';
      } else {
        h += '<pre>' + pre + '{...velden...}</pre><p style="color:#5c5e6b">Structuur onbekend (geen parser/composer in deze build).</p>';
      }
      const ex = EXAMPLES[r.d + ':' + r.id];
      if (ex) h += '<div class="__pdb_h">Voorbeeld uit onze eigen code</div><pre>' + pre + esc(ex) + '</pre>';

      const fwd = ANSWER.fwd[r.d + ':' + r.id];
      if (fwd) h += '<div class="__pdb_h">Antwoord van de server (gemeten)</div><div class="__pdb_chips">' + gotoChips(fwd.map(function(x){return 'IN:' + x;})) + '</div><p style="color:#5c5e6b;font-size:10px">Dit kwam terug toen we dit pakket zelf stuurden. Klik om door te springen.</p>';
      const bk = ANSWER.back[r.d + ':' + r.id];
      if (bk) h += '<div class="__pdb_h">Verzoek dat dit antwoord geeft (gemeten)</div><div class="__pdb_chips">' + gotoChips(bk.map(function(x){return 'OUT:' + x;})) + '</div>';

      const p = lastLogged(r);
      if (p) {
        const toks = decodeTokens(p);
        const when = new Date(p.timestamp).toLocaleTimeString();
        h += '<p>Laatst gelogd deze sessie (' + when + ', ' + (p.raw ? p.raw.byteLength : 0) + ' bytes):</p>';
        h += '<pre>' + (r.d === 'OUT' ? '{out:' : '{in:') + esc(r.s) + '}' + (toks ? esc(toks.map(tokPlain).join('')) : '<i>niet te decoderen</i>') + '</pre>';
      } else {
        h += '<p style="color:#5c5e6b">Nog niet gezien deze sessie. Doe de actie in-game (Packet Logger aan) en klik opnieuw om het echte packet te zien.</p>';
      }
      detailEl.innerHTML = h;

      const cp = detailEl.querySelector('[data-act="copy"]');
      if (cp) cp.addEventListener('click', function() {
        try { navigator.clipboard.writeText(String(r.id)); cp.textContent = 'Gekopieerd'; setTimeout(function() { cp.textContent = 'Kopieer header'; }, 900); } catch (_) {}
      });
      const sd = detailEl.querySelector('[data-act="sender"]');
      if (sd) sd.addEventListener('click', function() {
        let pay = '';
        if (p) { const toks = decodeTokens(p); if (toks) pay = toks.map(tokPlain).join(''); }
        window.__snd_fill('OUT', r.id, pay);
        const s = document.getElementById('__snd');
        if (s) { s.style.display = ''; if (window.__ghk_bringToFront) window.__ghk_bringToFront(s); }
      });
    }

    function showHelp() {
      selKey = null;
      renderList();
      detailEl.innerHTML = UITLEG;
    }

    function setDir(d) {
      dirFilter = d;
      btn.all.classList.toggle('on', d === null);
      btn.out.classList.toggle('on', d === 'OUT');
      btn.in.classList.toggle('on', d === 'IN');
      renderList();
    }

    listEl.addEventListener('click', function(e) {
      const row = e.target.closest('.__pdb_row');
      if (!row) return;
      selKey = row.getAttribute('data-k');
      const parts = selKey.split(':');
      const r = ROWS.concat(srvRows()).find(function(x) { return x.d === parts[0] && String(x.id) === parts[1]; });
      listEl.querySelectorAll('.__pdb_row.sel').forEach(function(el) { el.classList.remove('sel'); });
      row.classList.add('sel');
      if (r) renderDetail(r);
    });

    let t = 0;
    q.addEventListener('input', function() { clearTimeout(t); t = setTimeout(renderList, 80); });
    q.addEventListener('keydown', function(e) { e.stopPropagation(); }); // don't walk / chat while typing
    btn.all.addEventListener('click', function() { setDir(null); });
    btn.out.addEventListener('click', function() { setDir('OUT'); });
    btn.in.addEventListener('click', function() { setDir('IN'); });
    btn.nw.addEventListener('click', function() { onlyNew = !onlyNew; btn.nw.classList.toggle('on', onlyNew); renderList(); });
    btn.help.addEventListener('click', showHelp);
    function setCat(c) {
      catFilter = catFilter === c ? null : c;
      btn.mod.classList.toggle('on', catFilter === 'mod');
      btn.hid.classList.toggle('on', catFilter === 'hid');
      btn.srv.classList.toggle('on', catFilter === 'srv');
      renderList();
    }
    btn.mod.addEventListener('click', function() { setCat('mod'); });
    btn.hid.addEventListener('click', function() { setCat('hid'); });
    btn.srv.addEventListener('click', function() { setCat('srv'); });

    detailEl.innerHTML = UITLEG;
    window.__ghk_data.panel(panel, 'packets', function(d) {
      STRUCT = d.struct;
      DESC = d.desc;
      ROWS = rowsOf(d.data);
      window.__pdb.rows = ROWS;
      renderList();
    });

    // Console access: __pdb.find('place'), __pdb.get('OUT', 1258)
    window.__pdb = {
      rows: ROWS,
      find: function(s) { s = String(s).toLowerCase(); return ROWS.filter(function(r) { return r.hay.indexOf(s) >= 0; }); },
      get: function(dir, id) { return ROWS.find(function(r) { return r.d === dir && r.id === id; }) || null; },
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(build); });
  else window.__ghk_ready(build);
})();
