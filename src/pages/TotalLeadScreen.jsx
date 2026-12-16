// TotalLeadScreen.js
// Same card design + same data-fetch pattern as LeadsListScreen
// (FlatList, deduped infinite query, server-side search, "Showing 1 to N of T entries").
// Keeps: "Book" button on every card -> BookingFormScreen with the lead's details pre-filled.
// Adds : "View AI Call" button + AI Call modal (in-app audio player).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  TextInput,
  StatusBar,
  Platform,
  Linking,
  Alert,
  ActivityIndicator,
  Image,
  Animated,
  Dimensions,
  Keyboard,
  DeviceEventEmitter,
  Easing,
  Modal,
  PanResponder,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import Video from 'react-native-video';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useQuery, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import api from '../api/AxiosInstance';
import Icon1 from 'react-native-vector-icons/Ionicons';

const COLORS = {
  white: '#FFFFFF',
  mutedText: '#8A90B4',
  labelText: '#FFB85D',
  gold: '#f4c542',
  goldDim: '#f4c54218',
  goldBorder: '#f4c54235',
  accent: '#00cfff',
  accentDim: '#00cfff18',
  accentBorder: '#00cfff40',
  green: '#00C48C',
  red: '#FF6B6B',
  borderColor: '#ffffff20',
  modalBg: '#21283a',
};
const { height: SCREEN_HEIGHT, width: SCREEN_WIDTH } = Dimensions.get('window');
const scale = size => (SCREEN_WIDTH / 375) * size;
const verticalScale = size => (SCREEN_HEIGHT / 812) * size;

// Name of the booking form screen in your navigator.
// Register it like:  <Stack.Screen name="BookingFormScreen" component={BookingFormScreen} />
const BOOKING_FORM_ROUTE = 'BookingFormScreen';

// keyboard events (iOS "Will" = smoother, Android only has "Did")
const KB_SHOW = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const KB_HIDE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

const EMPTY_FILTERS = {
  company_id: null,
  rm_id: null,
  fromDate: null,
  toDate: null,
  project: null,
  location: null,
  active: null,
  lead_status: null,
  lead_sub_status: null,
  lead_qualification: null,
  call_status: null,
  siteVisitFromDate: null,
  siteVisitToDate: null,
  lead_source: null,
  no_remark: false,
};

// Status badge config (Prospect added)
const STATUS_META = {
  '1': { text: 'Active', color: COLORS.green, bg: '#00C48C22', border: '#00C48C60' },
  '2': { text: 'Inactive', color: COLORS.red, bg: '#FF6B6B22', border: '#FF6B6B60' },
  '5': { text: 'Booking Done', color: '#9aa5b4', bg: '#6b778522', border: '#6b778560' },
  '6': { text: 'Prospect', color: COLORS.gold, bg: '#f4c54222', border: '#f4c54260' },
};

/* ================= CALL ================= */
const makeCall = phoneNumber => {
  if (!phoneNumber) return;

  const cleanNumber = phoneNumber.replace(/\D/g, '');

  Alert.alert('Contact', `Choose an action for ${phoneNumber}`, [
    {
      text: 'Cancel',
      style: 'cancel',
    },
    {
      text: 'WhatsApp',
      onPress: async () => {
        const message = encodeURIComponent('Hello!');
        const appUrl = `whatsapp://send?phone=${cleanNumber}&text=${message}`;
        const webUrl = `https://wa.me/${cleanNumber}?text=${message}`;

        try {
          const supported = await Linking.canOpenURL(appUrl);

          if (supported) {
            await Linking.openURL(appUrl);
          } else {
            await Linking.openURL(webUrl);
          }
        } catch (error) {
          Alert.alert('Error', 'Unable to open WhatsApp.');
        }
      },
    },
    {
      text: 'Call',
      onPress: () => Linking.openURL(`tel:${phoneNumber}`),
    },
  ]);
};

const sendMail = async email => {
  if (!email) return;

  try {
    if (Platform.OS === 'android') {
      const gmailUrl = `googlegmail://co?to=${email}`;
      const supported = await Linking.canOpenURL(gmailUrl);

      if (supported) {
        await Linking.openURL(gmailUrl);
      } else {
        await Linking.openURL(`mailto:${email}`);
      }
    } else {
      await Linking.openURL(`mailto:${email}`);
    }
  } catch (error) {
    Alert.alert('Error', 'Unable to open email app.');
  }
};

/* ================= DATE HELPERS ================= */
const pad = n => String(n).padStart(2, '0');

const getTodayString = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// true if ANY feedback has a call back date equal to today
const isCallbackToday = feedbacks => {
  if (!Array.isArray(feedbacks)) return false;
  const today = getTodayString();

  return feedbacks.some(x => {
    if (!x?.call_back_date) return false;
    const raw = String(x.call_back_date).trim();

    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
      return raw.substring(0, 10) === today;
    }

    const d = new Date(raw);
    if (isNaN(d.getTime())) return false;
    return (
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` === today
    );
  });
};

/* ================= INLINE DROPDOWN ================= */
const ITEM_H = 42;
const SEARCH_H = 44;
const MAX_LIST_H = 220;
const LIST_GAP = 4; // marginTop of the list
const EXTRA_GAP = 16; // breathing space between list and keyboard

const DropdownField = ({
  label,
  data,
  value,
  onChange,
  error,
  scrollRef,
  scrollYRef,
  kbTopRef,
  placeholder,
}) => {
  const insets = useSafeAreaInsets();

  const [open, setOpen] = useState(false); // what the user wants
  const [mounted, setMounted] = useState(false); // keeps list alive while closing
  const [search, setSearch] = useState('');
  const heightAnim = useRef(new Animated.Value(0)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const triggerRef = useRef(null);
  const justOpened = useRef(false);

  const options = data || [];
  const selected = options.find(o => o.value === value);

  const filtered = options.filter(o =>
    String(o.label ?? '')
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  // list height follows the real content, capped at MAX_LIST_H
  const contentH = filtered.length === 0 ? 48 : filtered.length * ITEM_H;
  const targetH = Math.min(SEARCH_H + contentH, MAX_LIST_H);

  // latest values for the keyboard listener (it is registered only once)
  const openRef = useRef(false);
  const targetHRef = useRef(targetH);
  const topInsetRef = useRef(insets.top);
  openRef.current = open;
  targetHRef.current = targetH;
  topInsetRef.current = insets.top;

  /**
   * Scroll the sheet so that the WHOLE list (trigger + list) sits above the
   * keyboard and the field never goes above the visible top of the scroll area.
   * kbTop = Y of the keyboard top edge on the screen (null = no keyboard).
   */
  const ensureListVisible = kbTop => {
    if (!triggerRef.current || !scrollRef?.current) return;

    const run = viewTop => {
      if (!triggerRef.current) return;
      triggerRef.current.measureInWindow((x, y, w, h) => {
        const visibleBottom = kbTop || kbTopRef?.current || SCREEN_HEIGHT;
        const listBottom = y + h + LIST_GAP + targetHRef.current + EXTRA_GAP;

        let delta = 0;
        if (listBottom > visibleBottom) delta = listBottom - visibleBottom;

        // keep the field (and its label) inside the visible scroll area
        const minTop = viewTop + 24;
        if (y - delta < minTop) delta = y - minTop;

        if (delta > 1) {
          scrollRef.current?.scrollTo({
            y: (scrollYRef?.current || 0) + delta,
            animated: true,
          });
        }
      });
    };

    if (typeof scrollRef.current.measureInWindow === 'function') {
      scrollRef.current.measureInWindow((x, vy) => run(vy || 0));
    } else {
      run(topInsetRef.current + 60);
    }
  };

  // single place that runs every animation
  useEffect(() => {
    if (!open && !mounted) return;

    Animated.parallel([
      Animated.timing(heightAnim, {
        toValue: open ? targetH : 0,
        duration: open ? 220 : 180,
        easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(fadeAnim, {
        toValue: open ? 1 : 0,
        duration: open ? 220 : 160,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
    ]).start(({ finished }) => {
      if (!finished) return;
      if (open) {
        if (justOpened.current) {
          justOpened.current = false;
          ensureListVisible();
        }
      } else {
        setMounted(false);
        setSearch('');
        DeviceEventEmitter.emit('toggleBottomNav', true);
      }
    });
  }, [open, targetH]);

  // when the keyboard shows (user taps Search) -> re-scroll so the list stays visible
  useEffect(() => {
    const sub = Keyboard.addListener(KB_SHOW, e => {
      if (!openRef.current) return;
      const kbTop = e?.endCoordinates?.screenY;
      // wait a little so the sheet has resized / moved above the keyboard
      setTimeout(() => ensureListVisible(kbTop), Platform.OS === 'ios' ? 120 : 180);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    return () => DeviceEventEmitter.emit('toggleBottomNav', true);
  }, []);

  const toggle = () => {
    if (open) {
      Keyboard.dismiss();
      setOpen(false);
    } else {
      DeviceEventEmitter.emit('toggleBottomNav', false);
      justOpened.current = true;
      setMounted(true);
      setOpen(true);
    }
  };

  const handleSelect = item => {
    onChange && onChange(item.value);
    Keyboard.dismiss();
    setOpen(false);
  };

  const arrowRotate = fadeAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });

  return (
    <View collapsable={false} style={styles.field}>
      {label ? <Text style={styles.inputLabel}>{label}</Text> : null}

      {/* Trigger */}
      <TouchableOpacity
        ref={triggerRef}
        collapsable={false}
        style={[
          styles.dropdown,
          open && styles.dropdownOpen,
          error && styles.inputError,
        ]}
        onPress={toggle}
        activeOpacity={0.8}
      >
        <View style={styles.ddTriggerLeft}>
          <Text
            style={selected ? styles.selectedText : styles.placeholder}
            numberOfLines={1}
          >
            {selected ? selected.label : placeholder || 'Select...'}
          </Text>
        </View>

        {selected ? (
          <TouchableOpacity
            onPress={() => onChange && onChange(null)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={{ marginRight: 6 }}
          >
            <Icon name="close" size={15} color="#8a9daf" />
          </TouchableOpacity>
        ) : null}

        <Animated.View style={{ transform: [{ rotate: arrowRotate }] }}>
          <Icon name="keyboard-arrow-down" size={20} color="#8a9daf" />
        </Animated.View>
      </TouchableOpacity>

      {/* Animated list */}
      {mounted && (
        <Animated.View
          style={[
            styles.dropdownMenu,
            {
              height: heightAnim,
              opacity: fadeAnim,
              overflow: 'hidden',
              transform: [
                {
                  translateY: fadeAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-6, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={[styles.ddSearchWrap, { height: SEARCH_H }]}>
            <Icon
              name="search"
              size={16}
              color="#aaa"
              style={{ marginRight: 6 }}
            />
            <TextInput
              style={styles.ddSearchInput}
              placeholder="Search..."
              placeholderTextColor="#bbb"
              value={search}
              onChangeText={setSearch}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="done"
              blurOnSubmit
              underlineColorAndroid="transparent"
            />
            {search.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearch('')}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Icon name="close" size={14} color="#ccc" />
              </TouchableOpacity>
            )}
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            nestedScrollEnabled
          >
            {filtered.length === 0 ? (
              <Text style={styles.ddNoResult}>No results found</Text>
            ) : (
              filtered.map(item => {
                const isActive = item.value === value;
                return (
                  <TouchableOpacity
                    key={String(item.value)}
                    style={[
                      styles.dropdownItem,
                      { height: ITEM_H },
                      isActive && styles.dropdownItemActive,
                    ]}
                    onPress={() => handleSelect(item)}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.dropdownItemText,
                        isActive && styles.dropdownItemTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                    {isActive && (
                      <Icon name="check" size={16} color="#1482cc" />
                    )}
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </Animated.View>
      )}

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
};

const InputField = ({ label, placeholder, icon, value, onChange, onPress }) => (
  <View style={styles.field}>
    <Text style={styles.inputLabel}>{label}</Text>
    <TouchableOpacity activeOpacity={0.8} onPress={onPress}>
      <View style={styles.filterInputContainer}>
        <TextInput
          placeholder={placeholder}
          placeholderTextColor="#aab8c4"
          style={styles.filterInput}
          value={value || ''}
          onChangeText={onChange}
          editable={!onPress}
          pointerEvents={onPress ? 'none' : 'auto'}
        />
        {icon && <Icon name={icon} size={18} color="#1482cc" />}
      </View>
    </TouchableOpacity>
  </View>
);

const RemarksText = ({ remarks }) => {
  const [expanded, setExpanded] = useState(false);

  const shouldShowReadMore = remarks.length > 80;

  return (
    <Text style={styles.remarksCardText}>
      {expanded || !shouldShowReadMore
        ? remarks
        : `${remarks.substring(0, 80)}... `}

      {shouldShowReadMore && (
        <Text style={styles.readMore} onPress={() => setExpanded(!expanded)}>
          {expanded ? ' Read Less' : ' Read More'}
        </Text>
      )}
    </Text>
  );
};

/* ================= AI CALL HELPERS ================= */
const TEMP_META = {
  HOT: { color: COLORS.red },
  WARM: { color: COLORS.gold },
  COLD: { color: COLORS.accent },
  UNQUALIFIED: { color: '#9aa5b4' },
};

const CALL_STATUS_META = {
  COMPLETED: { color: COLORS.green, bg: '#00C48C22', border: '#00C48C60' },
  MISSED: { color: COLORS.red, bg: '#FF6B6B22', border: '#FF6B6B60' },
  FAILED: { color: COLORS.red, bg: '#FF6B6B22', border: '#FF6B6B60' },
};
const DEFAULT_CALL_STATUS = { color: COLORS.gold, bg: '#f4c54222', border: '#f4c54260' };

const formatDateTime = v => {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

// Full URL -> use as is. Relative key -> build from bucket + region.
// (If the bucket is private, the backend must send a signed URL.)
const getRecordingUrl = c => {
  const key = c?.recording_key ? String(c.recording_key).trim() : '';
  if (!key) return null;
  if (/^https?:\/\//i.test(key)) return key;
  if (!c?.recording_bucket) return null;
  const region = c.recording_region || 'ap-south-1';
  return `https://${c.recording_bucket}.s3.${region}.amazonaws.com/${encodeURI(
    key.replace(/^\/+/, ''),
  )}`;
};

const AIDetailRow = ({ label, value }) => {
  if (value === null || value === undefined || value === '') return null;
  return (
    <View style={styles.aiRow}>
      <Text style={styles.aiRowLabel}>{label}</Text>
      <Text style={styles.aiRowValue}>{String(value)}</Text>
    </View>
  );
};

const fmtTime = sec => {
  const t = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(t / 60)}:${pad(t % 60)}`;
};

// In-app audio player. Audio loads only after first Play.
// `active` / `onStart` let the parent keep only one player running.
const AudioPlayer = ({ uri, fallbackDuration = 0, active, onStart }) => {
  const videoRef = useRef(null);
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [duration, setDuration] = useState(fallbackDuration);
  const [current, setCurrent] = useState(0);
  const [barW, setBarW] = useState(0);

  // another player started -> pause this one
  useEffect(() => {
    if (!active) setPaused(true);
  }, [active]);

  const toggle = () => {
    if (error) {
      setError(false);
      setStarted(false);
      setCurrent(0);
    }
    if (!started || error) {
      setStarted(true);
      setLoading(true);
      setPaused(false);
      onStart && onStart();
      return;
    }
    if (paused) onStart && onStart();
    setPaused(p => !p);
  };

  const seekTo = x => {
    if (!started || !duration || !barW) return;
    const t = Math.min(Math.max(x / barW, 0), 1) * duration;
    videoRef.current?.seek(t);
    setCurrent(t);
  };

  const progress = duration > 0 ? Math.min(current / duration, 1) : 0;

  return (
    <View style={styles.audioWrap}>
      {started && !error && (
        <Video
          ref={videoRef}
          source={{ uri }}
          paused={paused}
          audioOnly
          playInBackground={false}
          ignoreSilentSwitch="ignore"
          progressUpdateInterval={250}
          style={styles.audioHidden}
          onLoad={d => {
            setDuration(d?.duration || fallbackDuration);
            setLoading(false);
          }}
          onBuffer={({ isBuffering }) => setLoading(isBuffering)}
          onProgress={p => setCurrent(p?.currentTime || 0)}
          onEnd={() => {
            setPaused(true);
            setCurrent(0);
            videoRef.current?.seek(0);
          }}
          onError={() => {
            setError(true);
            setLoading(false);
            setPaused(true);
          }}
        />
      )}

      <TouchableOpacity style={styles.audioPlayBtn} onPress={toggle} activeOpacity={0.8}>
        {loading ? (
          <ActivityIndicator size="small" color={COLORS.accent} />
        ) : (
          <Icon
            name={!started || paused || error ? 'play-arrow' : 'pause'}
            size={24}
            color={COLORS.accent}
          />
        )}
      </TouchableOpacity>

      <View style={{ flex: 1 }}>
        <TouchableOpacity
          activeOpacity={1}
          onLayout={e => setBarW(e.nativeEvent.layout.width)}
          onPress={e => seekTo(e.nativeEvent.locationX)}
          style={styles.audioBarTouch}
        >
          {/* pointerEvents none -> locationX stays relative to the touch area */}
          <View style={styles.audioBarBg} pointerEvents="none">
            <View style={[styles.audioBarFill, { width: `${progress * 100}%` }]} />
          </View>
        </TouchableOpacity>
        <View style={styles.audioTimeRow}>
          <Text style={styles.audioTime}>{fmtTime(current)}</Text>
          <Text style={styles.audioTime}>
            {error ? 'Unable to play' : duration ? fmtTime(duration) : '--:--'}
          </Text>
        </View>
      </View>
    </View>
  );
};

const AICallModal = ({ visible, lead, onClose }) => {
  const results = Array.isArray(lead?.ai_call_webhooks_call_results)
    ? lead.ai_call_webhooks_call_results
    : [];
  const [playingId, setPlayingId] = useState(null);

  useEffect(() => {
    if (!visible) setPlayingId(null);
  }, [visible]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.rmHistoryOverlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />

        <View style={styles.rmHistorySheet}>
          <View style={styles.handleBar} />

          <View style={styles.modalHeader}>
            <View style={[styles.filterModalTitleRow, { flex: 1 }]}>
              <Icon name="auto-awesome" size={18} color={COLORS.accent} />
              <Text style={[styles.modalTitle, { flexShrink: 1 }]} numberOfLines={1}>
                AI Calls{lead?.name ? ` · ${String(lead.name).trim()}` : ''}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <Icon name="close" size={20} color={COLORS.mutedText} />
            </TouchableOpacity>
          </View>

          <View style={styles.filterDivider} />

          {results.length === 0 ? (
            <Text style={styles.rmHistoryEmpty}>No AI call found</Text>
          ) : (
            <ScrollView
              style={styles.rmHistoryScroll}
              contentContainerStyle={{ paddingBottom: 12 }}
              showsVerticalScrollIndicator={false}
              nestedScrollEnabled
            >
              {results.map((c, idx) => {
                const cid = c?.id ?? idx;
                const temp =
                  TEMP_META[String(c?.qualification_temperature).toUpperCase()] ||
                  TEMP_META.UNQUALIFIED;
                const statusMeta =
                  CALL_STATUS_META[String(c?.call_status).toUpperCase()] || DEFAULT_CALL_STATUS;
                const req = c?.requirements || {};
                const hasReq = Object.values(req).some(Boolean);
                const objections = Array.isArray(c?.objections) ? c.objections : [];
                const recUrl = getRecordingUrl(c);
                const siteVisitKnown =
                  c?.site_visit_interested !== null && c?.site_visit_interested !== undefined;
                const siteVisitYes =
                  c?.site_visit_interested === true ||
                  c?.site_visit_interested === 1 ||
                  c?.site_visit_interested === '1';

                return (
                  <View key={cid} style={styles.aiCard}>
                    {/* header */}
                    <View style={styles.aiCardHeader}>
                      <Text style={styles.aiTrigger} numberOfLines={2}>
                        {c?.trigger_label || c?.trigger_name || 'AI Call'}
                      </Text>
                      <View
                        style={[
                          styles.aiBadge,
                          { backgroundColor: statusMeta.bg, borderColor: statusMeta.border },
                        ]}
                      >
                        <Text style={[styles.aiBadgeText, { color: statusMeta.color }]}>
                          {c?.call_status || 'N/A'}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.aiDate}>
                      {formatDateTime(c?.created_at)}
                      {c?.ai_call_id ? `  ·  ${c.ai_call_id}` : ''}
                    </Text>

                    {/* stats */}
                    <View style={styles.aiStatsRow}>
                      <View style={styles.aiStat}>
                        <Text style={styles.aiStatLabel}>TEMPERATURE</Text>
                        <Text style={[styles.aiStatValue, { color: temp.color }]}>
                          {c?.qualification_temperature || 'N/A'}
                        </Text>
                      </View>
                      <View style={styles.aiStat}>
                        <Text style={styles.aiStatLabel}>DURATION</Text>
                        <Text style={styles.aiStatValue}>{c?.call_duration ?? 0}s</Text>
                      </View>
                      <View style={styles.aiStat}>
                        <Text style={styles.aiStatLabel}>SCORE</Text>
                        <Text style={[styles.aiStatValue, { color: COLORS.accent }]}>
                          {c?.qualification_score ?? 'N/A'}
                        </Text>
                      </View>
                    </View>

                    {/* recording (plays inside the app) */}
                    {recUrl ? (
                      <>
                        <Text style={styles.aiSectionTitle}>RECORDING</Text>
                        <AudioPlayer
                          uri={recUrl}
                          fallbackDuration={Number(c?.call_duration) || 0}
                          active={playingId === cid}
                          onStart={() => setPlayingId(cid)}
                        />
                      </>
                    ) : null}

                    {c?.summary ? (
                      <>
                        <Text style={styles.aiSectionTitle}>SUMMARY</Text>
                        <Text style={styles.aiText}>{c.summary}</Text>
                      </>
                    ) : null}

                    {c?.next_action ? (
                      <>
                        <Text style={styles.aiSectionTitle}>NEXT ACTION</Text>
                        <Text style={[styles.aiText, { color: COLORS.gold }]}>
                          {c.next_action}
                        </Text>
                      </>
                    ) : null}

                    {/* details (only filled ones are shown) */}
                    <AIDetailRow label="Outcome" value={c?.outcome} />
                    {/* Budget / Purpose etc. only when REQUIREMENTS doesn't already show them */}
                    {!req.budget && <AIDetailRow label="Budget" value={c?.budget} />}
                    {!req.purpose && <AIDetailRow label="Purpose" value={c?.purpose_type} />}
                    {!req.configuration && <AIDetailRow label="Flat Type" value={c?.flat_type} />}
                    {!req.timeline && (
                      <AIDetailRow label="Planning To Buy" value={c?.planning_to_buy_date} />
                    )}
                    <AIDetailRow label="Callback By" value={c?.callback_by} />
                    <AIDetailRow label="Callback Due" value={formatDateTime(c?.callback_due_at)} />
                    <AIDetailRow label="Callback Reason" value={c?.callback_reason} />
                    <AIDetailRow label="Callback Notes" value={c?.callback_notes} />
                    {siteVisitKnown && (
                      <AIDetailRow
                        label="Site Visit Interested"
                        value={siteVisitYes ? 'Yes' : 'No'}
                      />
                    )}
                    <AIDetailRow label="Site Visit Date" value={c?.site_visit_date} />
                    <AIDetailRow label="Preferred Day" value={c?.site_visit_preferred_day} />

                    {hasReq && (
                      <>
                        <Text style={styles.aiSectionTitle}>REQUIREMENTS</Text>
                        <AIDetailRow label="Budget" value={req.budget} />
                        <AIDetailRow label="Purpose" value={req.purpose} />
                        <AIDetailRow label="Location" value={req.location} />
                        <AIDetailRow label="Timeline" value={req.timeline} />
                        <AIDetailRow label="Configuration" value={req.configuration} />
                      </>
                    )}

                    {objections.length > 0 && (
                      <>
                        <Text style={styles.aiSectionTitle}>OBJECTIONS</Text>
                        {objections.map((o, i) => (
                          <Text key={i} style={styles.aiText}>
                            • {typeof o === 'string' ? o : JSON.stringify(o)}
                          </Text>
                        ))}
                      </>
                    )}

                    {c?.remarks ? (
                      <>
                        <Text style={styles.aiSectionTitle}>REMARKS</Text>
                        <Text style={styles.aiText}>{c.remarks}</Text>
                      </>
                    ) : null}
                  </View>
                );
              })}
            </ScrollView>
          )}

          <View style={styles.filterDivider} />
          <View style={styles.rmHistoryBtnRow}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
              <Text style={styles.cancelBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

/* ================= SITE CARD (same design as Leads List) ================= */
const SiteCard = ({ data, navigation, onAICallPress }) => {
  const remarks =
    data?.propertyfeedbacks
      ?.map(x => x?.remarks)
      ?.filter(Boolean)
      ?.join(', ') || 'No Remarks Available';

  const aiCalls = Array.isArray(data?.ai_call_webhooks_call_results)
    ? data.ai_call_webhooks_call_results
    : [];

  const isTodayCard = isCallbackToday(data?.propertyfeedbacks);
  const cardBorderColor = isTodayCard ? '#30bb7896' : 'rgba(255,255,255,0.2)';

  const statusMeta = STATUS_META[String(data?.active)] || STATUS_META['2'];
  const isBookingDone = String(data?.active) === '5';

  const siteVisit =
    data?.propertyfeedbacks?.map(x => x?.site_visit_date).filter(Boolean).join(', ') || 'N/A';

  const callBack =
    data?.propertyfeedbacks
      ?.filter(x => x?.call_back_date)
      ?.map(x => `${x.call_back_date}${x.call_back_time ? ' / ' + x.call_back_time : ''}`)
      ?.join(', ') || 'N/A';

  // Opens the booking form with the lead's details already filled in.
  // On this screen each item IS the lead, so the lead id is data.id.
  const openBookingForm = () => {
    const rm = data?.relationshipManager;
    navigation.navigate(BOOKING_FORM_ROUTE, {
      leadId: data?.id,
      name: data?.name || '',
      phone: data?.phone || '',
      email: data?.email || '',
      projectId: data?.propertyproject?.id ?? data?.project_id ?? null,
      projectName: data?.propertyproject?.project_name || '',
      locationId:
        data?.propertylocation?.id ?? data?.location_of_property ?? null,
      locationName: data?.propertylocation?.name || '',
      sourceId: data?.mrreference?.id ?? data?.reference ?? null,
      sourceName: data?.mrreference?.mrf_name || '',
      rmId: rm?.id ?? rm?.usr_id ?? data?.rm_id ?? null,
      rmName: rm ? `${rm.usr_fname} ${rm.usr_lname}` : '',
    });
  };

  return (
    <View
      style={[
        styles.card,
        { borderColor: cardBorderColor, borderWidth: isTodayCard ? 1 : 0.5 },
      ]}
    >
      <View style={styles.cardTop}>
        <View style={styles.nameRow}>
          <Text style={styles.cardName} numberOfLines={2}>
            {data?.name || 'N/A'} |{' '}
            <Text style={styles.section}>{data?.propertyproject?.project_name}</Text>
          </Text>

          <View
            style={[
              styles.statusBadge,
              { backgroundColor: statusMeta.bg, borderColor: statusMeta.border },
            ]}
          >
            <Text style={[styles.statusText, { color: statusMeta.color }]}>
              {statusMeta.text}
            </Text>
          </View>

          <View style={styles.iconRow}>
            {!isBookingDone && (
              <TouchableOpacity
                onPress={() => navigation.navigate('MeetingsEdit', { id: data?.id })}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Icon name="edit" size={17} color={COLORS.accent} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.cardBody}>
        <View style={styles.leftCol}>
          <View style={styles.infoRow}>
            <Icon name="call" size={12} color={COLORS.accent} />
            <TouchableOpacity style={styles.infoTouch} onPress={() => makeCall(data?.phone)}>
              <Text style={styles.phoneText} numberOfLines={1}>
                {data?.phone || 'N/A'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.infoRow}>
            <Icon name="email" size={12} color={COLORS.accent} />
            <TouchableOpacity style={styles.infoTouch} onPress={() => sendMail(data?.email)}>
              <Text style={styles.emailText} numberOfLines={1}>
                {data?.email || 'N/A'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.infoRow}>
            <Icon name="event" size={12} color={COLORS.gold} />
            <Text style={styles.infoText} numberOfLines={1}>
              Visit: {siteVisit}
            </Text>
          </View>
        </View>

        <View style={styles.rightCol}>
          <View style={styles.infoRow}>
            <Text style={styles.rmLabelCard}>RM: </Text>
            <Text style={styles.rmValue} numberOfLines={1}>
              {data?.relationshipManager
                ? `${data.relationshipManager.usr_fname} ${data.relationshipManager.usr_lname}`
                : 'N/A'}
            </Text>
          </View>

          <View style={styles.infoRow}>
            <Icon name="location-on" size={12} color={COLORS.gold} />
            <Text style={styles.infoText} numberOfLines={1}>
              {data?.propertylocation?.name || 'N/A'}
            </Text>
          </View>

          <View style={styles.infoRow}>
            <Text style={styles.refLabel}>Source: </Text>
            <Text style={styles.refValue} numberOfLines={1}>
              {data?.mrreference?.mrf_name || 'N/A'}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.extraBlock}>
        <View style={styles.extraRow}>
          <Text style={styles.refLabel}>Project Form Name: </Text>
          <Text style={[styles.value, { flex: 1 }]} numberOfLines={1} ellipsizeMode="tail">
            {data?.project_form_name || 'N/A'}
          </Text>
        </View>

        <View style={styles.extraRow}>
          <Text style={styles.refLabel}>Call Back: </Text>
          <Text style={[styles.value, { flex: 1 }]}>{callBack}</Text>
        </View>

        <View style={styles.extraRow}>
          <Text style={styles.refLabel}>Remarks: </Text>
          <View style={{ flex: 1 }}>
            <RemarksText remarks={remarks} />
          </View>
        </View>
      </View>

      {/* Footer: [View Interaction] [View AI Call] [Book]            status
          Book is hidden when the lead is already "Booking Done".
          View AI Call shows only when the lead has AI call results. */}
      <View style={styles.cardFooter}>
        <View style={styles.footerButtons}>
          <TouchableOpacity
            style={styles.interactionBtn}
            onPress={() => navigation.navigate('AllInteractionsScreen', { id: data?.id })}
            activeOpacity={0.8}
          >
            <Icon name="forum" size={12} color={COLORS.accent} />
            <Text style={styles.interactionBtnText} numberOfLines={1}>View Interaction</Text>
          </TouchableOpacity>

          {aiCalls.length > 0 && (
            <TouchableOpacity
              style={styles.aiCallBtn}
              onPress={() => onAICallPress && onAICallPress(data)}
              activeOpacity={0.8}
            >
              <Icon name="auto-awesome" size={13} color={COLORS.gold} />
              <Text style={styles.aiCallBtnText} numberOfLines={1}>View AI Call</Text>
            </TouchableOpacity>
          )}

          {!isBookingDone && (
            <TouchableOpacity
              style={styles.bookButton}
              onPress={openBookingForm}
              activeOpacity={0.85}
            >
              <Text style={styles.bookButtonText}>Book</Text>
            </TouchableOpacity>
          )}
        </View>

        <Text style={styles.completed}>
          {data?.propertyfeedbacks?.map(x => x.propertycallstatus?.name).join(', ') || 'N/A'}
        </Text>
      </View>
    </View>
  );
};

/* ================= FILTER BOTTOM SHEET ================= */
const FilterBottomSheet = ({
  visible,
  onClose,
  filters,
  onChange,
  onApply,
  onReset,
  Property,
  callStatusListfetch,
  leadQualificationOptions,
  leadStatusOptions,
  leadSubStatusOptions,
  leadSourceOptions,
  Rm,
  projectOptions,
  LeadStatus,
  showFromPicker,
  showToPicker,
  showSiteFromPicker,
  showSiteToPicker,
  setShowFromPicker,
  setShowToPicker,
  setShowSiteFromPicker,
  setShowSiteToPicker,
  onDateChange,
}) => {
  const insets = useSafeAreaInsets();
  const translateY = useRef(new Animated.Value(SCREEN_HEIGHT)).current;
  const backdropAnim = useRef(new Animated.Value(0)).current;
  const [modalMounted, setModalMounted] = useState(false);
  const scrollAtTop = useRef(true);
  const isClosing = useRef(false);

  const scrollRef1 = useRef(null);
  const scrollYRef = useRef(0);

  // ── keyboard handling (manual, same on Android + iOS) ──
  // wrapRef = full-screen area that holds the sheet (bottom aligned)
  const wrapRef = useRef(null);
  const kbTopRef = useRef(null);
  const [wrapH, setWrapH] = useState(0);
  const [kbOverlap, setKbOverlap] = useState(0); // how much the keyboard covers the wrapper

  useEffect(() => {
    if (!modalMounted) return;

    const showSub = Keyboard.addListener(KB_SHOW, e => {
      const kbTop = e?.endCoordinates?.screenY ?? null;
      kbTopRef.current = kbTop;
      if (kbTop == null || !wrapRef.current) return;
      // If Android already resized the window, overlap is 0 -> no double shift.
      wrapRef.current.measureInWindow((x, y, w, h) => {
        setKbOverlap(Math.max(0, y + h - kbTop));
      });
    });
    const hideSub = Keyboard.addListener(KB_HIDE, () => {
      kbTopRef.current = null;
      setKbOverlap(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [modalMounted]);

  const animateOpen = () => {
    translateY.stopAnimation();
    backdropAnim.stopAnimation();

    translateY.setValue(SCREEN_HEIGHT);
    backdropAnim.setValue(0);

    Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        damping: 32,
        stiffness: 180,
        mass: 1,
        overshootClamping: true,
        useNativeDriver: true,
      }),
      Animated.timing(backdropAnim, {
        toValue: 1,
        duration: 280,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const animateClose = (vy = 0) => {
    if (isClosing.current) return;

    isClosing.current = true;

    Keyboard.dismiss();

    translateY.stopAnimation();
    backdropAnim.stopAnimation();

    const duration = vy > 1.2 ? 180 : 250;

    Animated.parallel([
      Animated.timing(translateY, {
        toValue: SCREEN_HEIGHT,
        duration,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(backdropAnim, {
        toValue: 0,
        duration: 220,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      isClosing.current = false;

      if (finished) {
        setModalMounted(false);
        setKbOverlap(0);
        onClose();
      }
    });
  };

  const snapBack = () => {
    Animated.spring(translateY, {
      toValue: 0,
      useNativeDriver: true,
      damping: 22,
      stiffness: 300,
      mass: 0.8,
    }).start();
  };

  // Drag from the handle
  const handlePan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
      onPanResponderGrant: () => {
        translateY.stopAnimation(val => {
          translateY.setOffset(val);
          translateY.setValue(0);
        });
      },
      onPanResponderMove: (_, g) => {
        translateY.setValue(g.dy > 0 ? g.dy : g.dy * 0.06);
      },
      onPanResponderRelease: (_, g) => {
        translateY.flattenOffset();
        if (g.dy > 80 || g.vy > 0.5) animateClose(g.vy);
        else snapBack();
      },
      onPanResponderTerminate: () => {
        translateY.flattenOffset();
        snapBack();
      },
    }),
  ).current;

  // Drag down from the content when scrolled to top
  const scrollPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) =>
        scrollAtTop.current && g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => {
        translateY.stopAnimation(val => {
          translateY.setOffset(val);
          translateY.setValue(0);
        });
      },
      onPanResponderMove: (_, g) => {
        if (g.dy > 0) translateY.setValue(g.dy);
      },
      onPanResponderRelease: (_, g) => {
        translateY.flattenOffset();
        if (g.dy > 80 || g.vy > 0.5) animateClose(g.vy);
        else snapBack();
      },
      onPanResponderTerminate: () => {
        translateY.flattenOffset();
        snapBack();
      },
    }),
  ).current;

  useEffect(() => {
    if (visible) {
      isClosing.current = false;
      setModalMounted(true);
      requestAnimationFrame(() => animateOpen());
    } else {
      if (modalMounted) animateClose();
    }
  }, [visible]);

  if (!modalMounted) return null;

  // sheet never taller than the space left above the keyboard / under the status bar
  const availableH = (wrapH || SCREEN_HEIGHT) - kbOverlap - insets.top - 8;
  const sheetMaxH = Math.min(SCREEN_HEIGHT * 0.9, availableH);

  // shared props for every dropdown inside the sheet
  const ddShared = { scrollRef: scrollRef1, scrollYRef, kbTopRef };

  return (
    <Modal
      transparent
      visible={modalMounted}
      onRequestClose={() => animateClose()}
      animationType="none"
      statusBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
    >
      <Animated.View style={[styles.backdrop, { opacity: backdropAnim }]}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={() => animateClose()}
        />
      </Animated.View>

      {/* KeyboardAvoidingView removed: the sheet is lifted manually by kbOverlap */}
      <View
        ref={wrapRef}
        collapsable={false}
        onLayout={e => setWrapH(e.nativeEvent.layout.height)}
        style={[styles.kavWrapper, { paddingBottom: kbOverlap }]}
        pointerEvents="box-none"
      >
        <Animated.View
          style={[
            styles.sheet,
            { maxHeight: sheetMaxH, transform: [{ translateY }] },
          ]}
        >
          <View {...handlePan.panHandlers} style={styles.dragHandleWrap}>
            <View style={styles.dragHandleLight} />
          </View>

          <ScrollView
            ref={scrollRef1}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            nestedScrollEnabled
            onScroll={e => {
              const y = e.nativeEvent.contentOffset.y;
              scrollYRef.current = y;
              scrollAtTop.current = y <= 2;
            }}
            contentContainerStyle={{
              paddingBottom: (kbOverlap > 0 ? 0 : Math.max(insets.bottom, 0)) + 24,
            }}
            {...scrollPan.panHandlers}
          >
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter Leads</Text>
            </View>

            <DropdownField
              label="Lead Source"
              data={leadSourceOptions}
              placeholder="Select Lead Source"
              value={filters.lead_source}
              onChange={value => onChange('lead_source', value)}
              {...ddShared}
            />
            <DropdownField
              label="Property Location"
              data={Property}
              placeholder="Select Location"
              value={filters.location}
              onChange={value => onChange('location', value)}
              {...ddShared}
            />
            <DropdownField
              label="Relationship Manager"
              data={Rm}
              placeholder="Select RM"
              value={filters.rm_id}
              onChange={value => onChange('rm_id', value)}
              {...ddShared}
            />

            <View style={styles.dateRow}>
              <View style={{ width: '48%' }}>
                <InputField
                  label="From Date"
                  placeholder="YYYY-MM-DD"
                  icon="calendar-today"
                  value={filters.fromDate}
                  onPress={() => setShowFromPicker(true)}
                />
              </View>
              <View style={{ width: '48%' }}>
                <InputField
                  label="To Date"
                  placeholder="YYYY-MM-DD"
                  icon="calendar-today"
                  value={filters.toDate}
                  onPress={() => setShowToPicker(true)}
                />
              </View>
            </View>

            <DropdownField
              label="Project"
              data={projectOptions}
              placeholder="Select Project"
              value={filters.project}
              onChange={value => onChange('project', value)}
              {...ddShared}
            />
            <DropdownField
              label="Lead Status"
              data={LeadStatus}
              placeholder="Select Status"
              value={filters.active}
              onChange={value => onChange('active', value)}
              {...ddShared}
            />

            {/* No Remarks checkbox */}
            <TouchableOpacity
              style={styles.checkboxRow}
              activeOpacity={0.8}
              onPress={() => onChange('no_remark', !filters.no_remark)}
            >
              <Icon
                name={filters.no_remark ? 'check-box' : 'check-box-outline-blank'}
                size={22}
                color={filters.no_remark ? COLORS.accent : COLORS.mutedText}
              />
              <Text style={styles.checkboxLabel}>No Remarks</Text>
            </TouchableOpacity>

            {/* Feedback section divider */}
            <View style={styles.sectionRow}>
              <Text style={styles.sectionTitle}>FeedBack</Text>
              <View style={styles.sectionLine} />
            </View>

            <DropdownField
              label="Call Status"
              data={callStatusListfetch}
              placeholder="Select Status"
              value={filters.call_status}
              onChange={value => onChange('call_status', value)}
              {...ddShared}
            />
            <DropdownField
              label="Lead Qualification"
              data={leadQualificationOptions}
              placeholder="Select Qualification"
              value={filters.lead_qualification}
              onChange={value => onChange('lead_qualification', value)}
              {...ddShared}
            />
            <DropdownField
              label="Lead Status"
              data={leadStatusOptions}
              placeholder="Select Status"
              value={filters.lead_status}
              onChange={value => onChange('lead_status', value)}
              {...ddShared}
            />
            <DropdownField
              label="Lead Sub Status"
              data={leadSubStatusOptions}
              placeholder="Select Sub Status"
              value={filters.lead_sub_status}
              onChange={value => onChange('lead_sub_status', value)}
              {...ddShared}
            />

            <View style={styles.dateRow}>
              <View style={{ width: '48%' }}>
                <InputField
                  label="Site Visit From Date"
                  placeholder="YYYY-MM-DD"
                  icon="calendar-today"
                  value={filters.siteVisitFromDate}
                  onPress={() => setShowSiteFromPicker(true)}
                />
              </View>
              <View style={{ width: '48%' }}>
                <InputField
                  label="Site Visit To Date"
                  placeholder="YYYY-MM-DD"
                  icon="calendar-today"
                  value={filters.siteVisitToDate}
                  onPress={() => setShowSiteToPicker(true)}
                />
              </View>
            </View>

            {showFromPicker && (
              <DateTimePicker
                value={filters.fromDate ? new Date(filters.fromDate) : new Date()}
                mode="date"
                display="default"
                onChange={(e, d) => onDateChange(e, d, 'fromDate')}
              />
            )}
            {showToPicker && (
              <DateTimePicker
                value={filters.toDate ? new Date(filters.toDate) : new Date()}
                mode="date"
                display="default"
                onChange={(e, d) => onDateChange(e, d, 'toDate')}
              />
            )}
            {showSiteFromPicker && (
              <DateTimePicker
                value={
                  filters.siteVisitFromDate
                    ? new Date(filters.siteVisitFromDate)
                    : new Date()
                }
                mode="date"
                display="default"
                onChange={(e, d) => onDateChange(e, d, 'siteVisitFromDate')}
              />
            )}
            {showSiteToPicker && (
              <DateTimePicker
                value={
                  filters.siteVisitToDate
                    ? new Date(filters.siteVisitToDate)
                    : new Date()
                }
                mode="date"
                display="default"
                onChange={(e, d) => onDateChange(e, d, 'siteVisitToDate')}
              />
            )}

            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.resetBtn} onPress={onReset}>
                <Icon
                  name="refresh"
                  size={16}
                  color="#5a7080"
                  style={{ marginRight: 6 }}
                />
                <Text style={styles.resetBtnText}>Reset</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.applyBtn} onPress={onApply}>
                <Text style={styles.applyBtnText}>Apply Filter</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
};

/* ================= MAIN SCREEN ================= */
const TotalLeadScreen = () => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const listRef = useRef(null);

  const [searchText, setSearchText] = useState('');
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [showTopBtn, setShowTopBtn] = useState(false);

  // ── AI call sheet (lead is kept after close so there is no empty flash while sliding out) ──
  const [aiCallLead, setAiCallLead] = useState(null);
  const [aiCallVisible, setAiCallVisible] = useState(false);

  const openAICall = lead => {
    setAiCallLead(lead);
    setAiCallVisible(true);
  };

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState();

  // one flag per date picker (so two pickers never open together)
  const [showFromPicker, setShowFromPicker] = useState(false);
  const [showToPicker, setShowToPicker] = useState(false);
  const [showSiteFromPicker, setShowSiteFromPicker] = useState(false);
  const [showSiteToPicker, setShowSiteToPicker] = useState(false);

  const formatDate = date => {
    if (!date) return '';
    const d = new Date(date);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  const onChange = (key, value) => {
    setFilters(prev => ({ ...prev, [key]: value }));
  };

  const onDateChange = (event, selectedDate, key) => {
    const closers = {
      fromDate: setShowFromPicker,
      toDate: setShowToPicker,
      siteVisitFromDate: setShowSiteFromPicker,
      siteVisitToDate: setShowSiteToPicker,
    };
    closers[key] && closers[key](false);
    if (event?.type === 'dismissed') return;
    if (selectedDate) onChange(key, formatDate(selectedDate));
  };

  /* ================= INFINITE QUERY (same pattern as Leads List) ================= */
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isFetching,
  } = useInfiniteQuery({
    queryKey: ['TotalLead', appliedFilters, searchText],
    queryFn: async ({ pageParam = 1 }) => {
      // read ONLY the applied filters, so editing the sheet never changes the running query
      const f = appliedFilters || EMPTY_FILTERS;

      const res = await api.get('/api/pm/getAllPropertyLeadsWithAndWihoutRM', {
        params: {
          page: pageParam,
          limit: 20,
          search: searchText || undefined,
          company_id: f.company_id || undefined,
          rm_id: f.rm_id || undefined,
          fromDate: f.fromDate || undefined,
          toDate: f.toDate || undefined,
          project: f.project || undefined,
          location: f.location || undefined,
          active: f.active || undefined,
          status: f.active || undefined,
          lead_status: f.lead_status || undefined,
          lead_sub_status: f.lead_sub_status || undefined,
          lead_qualification: f.lead_qualification || undefined,
          call_status: f.call_status || undefined,
          siteVisitFromDate: f.siteVisitFromDate || undefined,
          siteVisitToDate: f.siteVisitToDate || undefined,
          reference: f.lead_source || undefined,
          no_remark: f.no_remark ? true : undefined,
        },
      });
      return res.data;
    },
    getNextPageParam: lastPage => {
      const { currentPage, totalPages } = lastPage;
      return currentPage < totalPages ? currentPage + 1 : undefined;
    },
    initialPageParam: 1,
  });

  // flatten every page and remove duplicate ids (same as Leads List)
  const leads = useMemo(() => {
    const all = data?.pages?.flatMap(page => page.data) || [];
    const seen = new Set();
    return all.filter(item => {
      if (!item?.id || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [data]);

  const totalRecords = data?.pages?.[0]?.totalRecords;

  const handleLoadMore = () => {
    if (hasNextPage && !isFetchingNextPage) fetchNextPage();
  };

  /* ================= FILTER QUERIES ================= */
  const { data: AllProperty } = useQuery({
    queryKey: ['AllProperty'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllPropertyLocation');
      return res.data.data;
    },
  });

  const { data: allRmList = [] } = useQuery({
    queryKey: ['allRMList'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllRM');
      return res?.data?.data;
    },
  });

  const { data: projectList = [] } = useQuery({
    queryKey: ['project'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllPropertyProjects');
      return res.data.data || [];
    },
  });

  const { data: callStatusList = [] } = useQuery({
    queryKey: ['callStatus'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllPropertyCallStatus');
      return res.data.data || [];
    },
  });
  const { data: leadQualificationList = [] } = useQuery({
    queryKey: ['leadQualification'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllPropertyLeadQualification');
      return res.data.data || [];
    },
  });
  const { data: leadStatusList = [] } = useQuery({
    queryKey: ['leadStatus'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllPropertyLeadStatus');
      return res.data.data || [];
    },
  });
  const { data: leadSubStatusList = [] } = useQuery({
    queryKey: ['leadSubStatus'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllPropertyLeadSubStatus');
      return res.data.data || [];
    },
  });

  // Fetch Lead Source (Mr References)
  const { data: mrReferenceList = [] } = useQuery({
    queryKey: ['mrReferences'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllMrReferences', {
        params: { limit: 'all' },
      });
      return res.data.data || [];
    },
  });

  /* ================= DATA MAPPING ================= */
  const toOptions = list => list?.map(item => ({ label: item.name, value: item.id })) || [];

  const Property = toOptions(AllProperty);
  const Rm = toOptions(allRmList);
  const leadQualificationOptions = toOptions(leadQualificationList);
  const leadStatusOptions = toOptions(leadStatusList);
  const leadSubStatusOptions = toOptions(leadSubStatusList);
  const callStatusListfetch = toOptions(callStatusList);
  const projectOptions =
    projectList?.map(item => ({ label: item.project_name, value: item.id })) || [];
  const leadSourceOptions =
    mrReferenceList?.map(item => ({ label: item.mrf_name, value: item.id })) || [];

  const LeadStatus = [
    { label: 'Active', value: '1' },
    { label: 'Inactive', value: '2' },
    { label: 'Booking Done', value: '5' },
    { label: 'Prospect', value: '6' },
  ];

  /* ================= HANDLERS ================= */
  const applyFilter = () => {
    setAppliedFilters(filters);
    setShowFilterModal(false);
  };

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
    setShowFilterModal(false);
  };

  const scrollToTop = () => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  useFocusEffect(
    React.useCallback(() => {
      return () => {
        queryClient.resetQueries({ queryKey: ['TotalLead'] });
      };
    }, [queryClient]),
  );

  /* ================= RENDER ================= */
  return (
    <View style={styles.container}>
      <Image
        source={require('../asset/image/bg-img.png')}
        style={styles.bgImageFixed}
        resizeMode="cover"
      />
      <View style={styles.overlay} />
      <SafeAreaView style={styles.safeArea} edges={['left', 'right']}>
        <StatusBar
          translucent
          backgroundColor="transparent"
          barStyle="light-content"
        />

        {/* TOP BAR: [back + icon + title] ............ [filter] */}
        <View
          style={[styles.topBarContainer, { paddingTop: insets.top + verticalScale(10) }]}
        >
          <View style={styles.topBar}>
            <View style={styles.leftHeader}>
              <TouchableOpacity
                onPress={() => navigation.goBack()}
                style={styles.backBtn}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Icon1 name="chevron-back" size={23} color="#fff" />
              </TouchableOpacity>
              <Icon name="people" size={23} color="#ffffff" />
              <Text style={styles.screenTitle} numberOfLines={1}>
                Total Leads Till Date
              </Text>
            </View>

            <TouchableOpacity
              style={styles.iconBtn}
              activeOpacity={0.75}
              onPress={() => setShowFilterModal(true)}
            >
              <Icon name="filter-alt" size={16} color={COLORS.accent} />
            </TouchableOpacity>
          </View>
        </View>

        {/* LIST (FlatList, same as Leads List) */}
        <FlatList
          ref={listRef}
          data={leads}
          keyExtractor={(item, i) => (item?.id != null ? `lead-${item.id}` : `lead-idx-${i}`)}
          renderItem={({ item }) => (
            <SiteCard data={item} navigation={navigation} onAICallPress={openAICall} />
          )}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          onScroll={e => setShowTopBtn(e.nativeEvent.contentOffset.y > 200)}
          scrollEventThrottle={100}
          ListHeaderComponent={
            <>
              {/* SEARCH */}
              <View style={styles.searchRow}>
                <View style={styles.searchBox}>
                  <Icon name="search" size={16} color={COLORS.mutedText} />
                  <TextInput
                    placeholder="Search name / phone / email..."
                    placeholderTextColor={COLORS.mutedText}
                    value={searchText}
                    onChangeText={setSearchText}
                    style={styles.searchInput}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {searchText ? (
                    <TouchableOpacity onPress={() => setSearchText('')}>
                      <Icon name="close" size={15} color={COLORS.mutedText} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>

              {/* COUNT */}
              {totalRecords != null && (
                <View style={styles.countRow}>
                  <Text style={styles.countText}>
                    Showing {leads.length ? 1 : 0} to {leads.length} of {totalRecords} entries
                  </Text>
                  {isFetching && !isFetchingNextPage && !isLoading && (
                    <ActivityIndicator size="small" color="#fff" />
                  )}
                </View>
              )}

              {isLoading && (
                <View style={styles.initialLoader}>
                  <ActivityIndicator size="large" color="#fff" />
                </View>
              )}

              {!isLoading && leads.length === 0 && (
                <View style={styles.emptyWrap}>
                  <Icon name="people" size={48} color="rgba(255,255,255,0.25)" />
                  <Text style={styles.empty}>No data found</Text>
                </View>
              )}
            </>
          }
          ListFooterComponent={
            isFetchingNextPage ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color="#fff" />
                <Text style={styles.footerText}>Loading more...</Text>
              </View>
            ) : null
          }
        />

        {/* FILTER BOTTOM SHEET (animated Modal) */}
        <FilterBottomSheet
          visible={showFilterModal}
          onClose={() => setShowFilterModal(false)}
          filters={filters}
          onChange={onChange}
          onApply={applyFilter}
          onReset={resetFilters}
          Property={Property}
          callStatusListfetch={callStatusListfetch}
          leadQualificationOptions={leadQualificationOptions}
          leadStatusOptions={leadStatusOptions}
          leadSubStatusOptions={leadSubStatusOptions}
          leadSourceOptions={leadSourceOptions}
          Rm={Rm}
          projectOptions={projectOptions}
          LeadStatus={LeadStatus}
          showFromPicker={showFromPicker}
          showToPicker={showToPicker}
          showSiteFromPicker={showSiteFromPicker}
          showSiteToPicker={showSiteToPicker}
          setShowFromPicker={setShowFromPicker}
          setShowToPicker={setShowToPicker}
          setShowSiteFromPicker={setShowSiteFromPicker}
          setShowSiteToPicker={setShowSiteToPicker}
          onDateChange={onDateChange}
        />

        {/* AI CALL DETAILS SHEET */}
        <AICallModal
          visible={aiCallVisible}
          lead={aiCallLead}
          onClose={() => setAiCallVisible(false)}
        />

        {/* TOP BUTTON */}
        {showTopBtn && (
          <TouchableOpacity style={styles.topButton} onPress={scrollToTop} activeOpacity={0.8}>
            <Icon name="keyboard-arrow-up" size={26} color="#fff" />
          </TouchableOpacity>
        )}
      </SafeAreaView>
    </View>
  );
};

export default TotalLeadScreen;

/* ================= STYLES ================= */
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a2d3e' },
  bgImageFixed: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: SCREEN_WIDTH,
    height: Dimensions.get('screen').height,
  },
  safeArea: { flex: 1, backgroundColor: 'transparent' },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: SCREEN_WIDTH,
    height: Dimensions.get('screen').height,
    backgroundColor: 'rgba(18,32,48,0.72)',
  },

  /* ── Header pill ── */
  topBarContainer: {
    paddingHorizontal: scale(10),
    paddingBottom: verticalScale(10),
  },
  topBar: {
    height: 42,
    borderRadius: scale(22),
    backgroundColor: 'rgba(255,255,255,0.15)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scale(14),
  },
  leftHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  backBtn: {
    paddingRight: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  screenTitle: {
    color: '#ffffff',
    fontSize: 15,
    marginLeft: 6,
    fontWeight: '700',
    flexShrink: 1,
  },
  iconBtn: {
    width: 30,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,207,255,0.12)',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
  },

  /* ── List ── */
  listContent: { paddingHorizontal: 12, paddingBottom: 100 },
  initialLoader: { paddingVertical: 32, alignItems: 'center' },
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
  },
  footerText: { color: '#fff', fontSize: 12 },
  emptyWrap: { alignItems: 'center', marginTop: 80, gap: 12 },
  empty: { color: 'rgba(255,255,255,0.40)', fontSize: 15 },

  /* ── Search + count (same as Leads List) ── */
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, marginTop: 2 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderColor,
    borderRadius: 20,
    paddingHorizontal: 12,
    height: 40,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  searchInput: { color: COLORS.white, marginLeft: 8, fontSize: 13, flex: 1, paddingVertical: 0 },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  countText: { color: COLORS.mutedText, fontSize: 12, fontWeight: '600' },

  /* ── Lead Card (same as Leads List) ── */
  card: {
    backgroundColor: 'rgba(4, 35, 70, 0.62)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 0.5,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  cardTop: { marginBottom: 8 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardName: { color: COLORS.white, fontWeight: '800', fontSize: 13, flex: 1, minWidth: 0 },
  statusBadge: { borderRadius: 20, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 0.8, flexShrink: 0 },
  statusText: { fontSize: 10, fontWeight: '700' },
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 0 },
  divider: { height: 0.5, backgroundColor: 'rgba(255,255,255,0.12)', marginBottom: 8 },
  cardBody: { flexDirection: 'row', gap: 8 },
  leftCol: { flex: 1, gap: 5, minWidth: 0 },
  rightCol: { flex: 1, gap: 5, minWidth: 0 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 },
  infoTouch: { flexShrink: 1 },
  infoText: { color: COLORS.mutedText, fontSize: 11, flexShrink: 1 },
  rmLabelCard: { color: COLORS.gold, fontSize: 11, fontWeight: '600' },
  rmValue: { color: COLORS.gold, fontSize: 11, fontWeight: '600', flexShrink: 1 },
  refLabel: { color: COLORS.labelText, fontSize: 10, fontWeight: '600' },
  refValue: { color: COLORS.labelText, fontSize: 10, flexShrink: 1 },
  section: { color: 'rgba(0, 208, 255, 0.84)' },
  value: { color: COLORS.white, fontSize: 11, flexShrink: 1 },
  phoneText: {
    color: '#00acc1',
    backgroundColor: 'rgba(0, 172, 193, 0.15)',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
    fontWeight: '600',
    fontSize: 11,
    flexShrink: 1,
    overflow: 'hidden',
  },
  emailText: {
    color: '#00acc1',
    textDecorationLine: 'underline',
    fontWeight: '500',
    fontSize: 11,
    flexShrink: 1,
  },
  extraBlock: {
    marginTop: 8,
    paddingTop: 8,
    gap: 5,
    borderTopWidth: 0.5,
    borderTopColor: 'rgba(255,255,255,0.12)',
  },
  extraRow: { flexDirection: 'row', alignItems: 'flex-start' },
  remarksCardText: { fontSize: 11, color: COLORS.white, lineHeight: 16 },
  readMore: { color: COLORS.accent, fontWeight: '600' },
  cardFooter: { marginTop: 10, gap: 8 },
  footerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
    gap: 6,
  },
  interactionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    backgroundColor: COLORS.accentDim,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  interactionBtnText: { color: COLORS.accent, fontSize: 11, fontWeight: '600' },
  // Book button: filled, so it stands out from "View Interaction"
  bookButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#4aa3df',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    flexShrink: 0,
    elevation: 3,
    shadowColor: '#1d6fe0',
    shadowOpacity: 0.5,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  bookButtonText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  completed: { color: COLORS.mutedText, fontSize: 11, lineHeight: 15, textAlign: 'right', alignSelf: 'stretch' },

  /* ── Top button (FAB style) ── */
  topButton: {
    position: 'absolute',
    bottom: 100,
    right: 20,
    backgroundColor: '#4aa3df',
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#1a7abf',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.6,
    shadowRadius: 10,
    elevation: 12,
    zIndex: 999,
  },

  /* ── Modal common (used by AI Call sheet) ── */
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { color: '#d7dbe2', fontSize: 17, fontWeight: '700' },
  cancelBtn: {
    backgroundColor: '#2b3348',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#39415a',
  },
  cancelBtnText: { color: '#c3cbdb', fontWeight: '600', fontSize: 13 },
  handleBar: {
    width: 38,
    height: 4,
    backgroundColor: '#b0bec5',
    borderRadius: 4,
    alignSelf: 'center',
    marginBottom: 14,
  },
  filterModalTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  filterDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.08)', marginVertical: 12 },
  rmHistoryOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  rmHistorySheet: {
    backgroundColor: COLORS.modalBg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 34 : 24,
    maxHeight: SCREEN_HEIGHT * 0.85,
    width: '100%',
  },
  rmHistoryEmpty: {
    color: COLORS.mutedText,
    textAlign: 'center',
    marginVertical: 32,
    fontSize: 13,
  },
  rmHistoryBtnRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  rmHistoryScroll: { flexShrink: 1, width: '100%' },

  /* ── AI Call ── */
  aiCallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    backgroundColor: COLORS.goldDim,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  aiCallBtnText: { color: COLORS.gold, fontSize: 11, fontWeight: '600' },
  aiCard: {
    backgroundColor: '#2b3348',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#39415a',
  },
  aiCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  aiTrigger: { color: '#fff', fontSize: 13, fontWeight: '700', flex: 1 },
  aiBadge: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3, borderWidth: 0.8 },
  aiBadgeText: { fontSize: 10, fontWeight: '700' },
  aiDate: { color: COLORS.mutedText, fontSize: 11, marginTop: 4 },
  aiStatsRow: {
    flexDirection: 'row',
    marginTop: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#ffffff10',
  },
  aiStat: { flex: 1, alignItems: 'center' },
  aiStatLabel: { color: COLORS.mutedText, fontSize: 9, fontWeight: '600', letterSpacing: 0.4 },
  aiStatValue: { color: '#fff', fontSize: 12, fontWeight: '700', marginTop: 2 },
  aiSectionTitle: {
    color: COLORS.labelText,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
    marginTop: 12,
    marginBottom: 4,
  },
  aiText: { color: '#c3cbdb', fontSize: 12, lineHeight: 18 },
  aiRow: { flexDirection: 'row', marginTop: 6, gap: 8 },
  aiRowLabel: { color: COLORS.mutedText, fontSize: 11, fontWeight: '600', width: 110 },
  aiRowValue: { color: '#fff', fontSize: 11, flex: 1 },
  audioWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.accentDim,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  audioHidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  audioPlayBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,207,255,0.15)',
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  audioBarTouch: { height: 22, justifyContent: 'center' },
  audioBarBg: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  audioBarFill: { height: 4, backgroundColor: COLORS.accent },
  audioTimeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  audioTime: { color: COLORS.mutedText, fontSize: 10 },

  /* ── Filter bottom sheet ── */
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  kavWrapper: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#21283a',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    maxHeight: SCREEN_HEIGHT * 0.9,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 20,
  },
  dragHandleWrap: { alignItems: 'center', paddingBottom: 8, paddingTop: 4 },
  dragHandleLight: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#b0bec5',
    alignSelf: 'center',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  sheetTitle: { color: '#d7dbe2', fontSize: 18, fontWeight: '700' },
  dateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 10,
  },
  sectionTitle: { color: '#ffb300', fontSize: 14, fontWeight: '600' },
  sectionLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#39415a',
    marginLeft: 10,
  },

  inputLabel: {
    color: '#9aa8bd',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 2,
    marginTop: 2,
  },
  field: { marginBottom: 5, width: '100%' },

  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#2b3348',
    borderWidth: 1,
    borderColor: '#39415a',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  dropdownOpen: { borderColor: '#4aa3df', backgroundColor: '#28304a' },
  inputError: { borderColor: '#e05a2b' },
  errorText: { color: '#e05a2b', fontSize: 11, marginTop: 4 },
  dropdownMenu: {
    marginTop: LIST_GAP,
    backgroundColor: '#2b3348',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#39415a',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 6,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#323a52',
  },
  dropdownItemActive: { backgroundColor: 'rgba(74,163,223,0.15)' },
  dropdownItemText: {
    flex: 1,
    fontSize: 13,
    color: '#c3cbdb',
    fontWeight: '500',
  },
  dropdownItemTextActive: { color: '#7cc4f2', fontWeight: '700' },
  placeholder: { color: '#8a9daf', fontSize: 13 },
  selectedText: { color: '#e6ebf2', fontSize: 13, fontWeight: '600' },
  ddTriggerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  ddSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#39415a',
    backgroundColor: '#28304a',
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
  },
  ddSearchInput: { flex: 1, fontSize: 13, color: '#e6ebf2', padding: 0 },
  ddNoResult: {
    textAlign: 'center',
    color: '#6b7690',
    fontSize: 12,
    paddingVertical: 16,
  },

  filterInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#2b3348',
    borderWidth: 1,
    borderColor: '#39415a',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 48,
  },
  filterInput: {
    flex: 1,
    color: '#aab8c4',
    fontSize: 14,
    fontWeight: '500',
    paddingVertical: 0,
  },

  // ── No Remarks checkbox ──
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    marginBottom: 8,
  },
  checkboxLabel: { color: '#c3cbdb', fontSize: 13, fontWeight: '600' },

  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    gap: 10,
  },
  resetBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#2b3348',
    borderWidth: 1,
    borderColor: '#39415a',
  },
  resetBtnText: { fontSize: 14, color: '#c3cbdb', fontWeight: '600' },
  applyBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#1e9ce8',
    justifyContent: 'center',
    alignItems: 'center',
  },
  applyBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
});