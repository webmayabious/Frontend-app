// FollowUpsScreen.js (Filter UI same as TotalLeadScreen - logic unchanged)
// + "Book" button on every card -> opens BookingFormScreen with lead details pre-filled
import React, { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StatusBar,
  Platform,
  Alert,
  Linking,
  Image,
  Keyboard,
  Animated,
  DeviceEventEmitter,
  Dimensions,
  Easing,
  Modal,
  PanResponder,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useNavigation } from '@react-navigation/native';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import api from '../api/AxiosInstance';
import Icon1 from 'react-native-vector-icons/Ionicons';
const COLORS = {
  white: '#FFFFFF',
  mutedText: '#8A90B4',
};
const { height: SCREEN_HEIGHT, width: SCREEN_WIDTH } = Dimensions.get('window');
const scale = size => (SCREEN_WIDTH / 375) * size;
const verticalScale = size => (SCREEN_HEIGHT / 812) * size;

// route name of the booking screen in your navigator
const BOOKING_ROUTE = 'BookingFormScreen';

// keyboard events (iOS "Will" = smoother, Android only has "Did")
const KB_SHOW = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const KB_HIDE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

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
            // Opens WhatsApp Web or the app if installed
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
        // Fallback to mailto
        await Linking.openURL(`mailto:${email}`);
      }
    } else {
      // iOS
      await Linking.openURL(`mailto:${email}`);
    }
  } catch (error) {
    Alert.alert('Error', 'Unable to open email app.');
  }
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

/* ================= SMALL SHARED PIECES ================= */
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

const RemarksRow = ({ remarks }) => (
  <View style={styles.remarksRow}>
    <Text style={styles.label}>Remarks:</Text>
    <View style={{ flex: 1 }}>
      <RemarksText remarks={remarks} />
    </View>
  </View>
);

const StatusBadge = ({ active, allowBookingDone = true }) => {
  const isActive = active === '1';
  const isDone = allowBookingDone && active === '5';
  return (
    <View
      style={[
        styles.activeBadge,
        {
          backgroundColor: isActive
            ? 'rgba(45,168,94,0.15)'
            : isDone
            ? 'rgba(107,119,133,0.25)'
            : 'rgba(224,90,43,0.15)',
        },
      ]}
    >
      <Text
        style={[
          styles.activeText,
          {
            color: isActive ? '#2da85e' : isDone ? '#aab8c4' : '#e05a2b',
          },
        ]}
      >
        {isActive ? 'Active' : isDone ? 'Booking Done' : 'Inactive'}
      </Text>
    </View>
  );
};

const PhoneLink = ({ phone }) => (
  <TouchableOpacity onPress={() => makeCall(phone)}>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Text style={styles.label}>Phone: </Text>
      <Text style={styles.phoneText}>{phone || 'N/A'}</Text>
    </View>
  </TouchableOpacity>
);

const EmailLink = ({ email }) => (
  <TouchableOpacity onPress={() => sendMail(email)}>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Text style={styles.label}>Email: </Text>
      <Text style={styles.emailText}>{email || 'N/A'}</Text>
    </View>
  </TouchableOpacity>
);

// Footer: [View Interaction] [Book]            status
// Book is hidden when the lead is already "Booking Done".
const CardFooter = ({ onViewInteraction, onBook, showBook = true, status }) => (
  <View style={styles.cardFooter}>
    <View style={styles.footerButtons}>
      <TouchableOpacity style={styles.button} onPress={onViewInteraction}>
        <Icon name="forum" size={12} color={'#00cfff'} />
        <Text style={styles.buttonText}>View Interaction</Text>
      </TouchableOpacity>

      {showBook && onBook ? (
        <TouchableOpacity
          style={styles.bookButton}
          onPress={onBook}
          activeOpacity={0.85}
        >
          <Text style={styles.bookButtonText}>Book</Text>
        </TouchableOpacity>
      ) : null}
    </View>
    <Text style={styles.completed}>{status}</Text>
  </View>
);

const TopBar = ({ icon, title, onBack, onFilter }) => {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.topBarContainer,
        { paddingTop: insets.top + verticalScale(10) },
      ]}
    >
      <View style={styles.topBar}>
        <View style={styles.leftHeader}>
          <TouchableOpacity
            onPress={onBack}
            style={styles.backBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Icon1 name="chevron-back" size={23} color="#fff" />
          </TouchableOpacity>
          <Icon name={icon} size={20} color="#ffffff" />
          <Text style={styles.screenTitle} numberOfLines={1}>
            {title}
          </Text>
        </View>

        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onFilter}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Icon name="filter-alt" size={18} color="#00e5ff" />
        </TouchableOpacity>
      </View>
    </View>
  );
};

/* ================= FILTER BOTTOM SHEET ================= */
const FilterBottomSheet = ({
  visible,
  onClose,
  onApply,
  onReset,
  renderFields,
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
              paddingBottom:
                (kbOverlap > 0 ? 0 : Math.max(insets.bottom, 0)) + 24,
            }}
            {...scrollPan.panHandlers}
          >
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter Leads</Text>
            </View>

            {renderFields({ scrollRef: scrollRef1, scrollYRef, kbTopRef })}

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

/* ================= REMARKS MODAL (shared) ================= */
const RemarksModal = ({ show, text, onClose }) =>
  show ? (
    <View style={styles.modalOverlay}>
      <View style={styles.modalCard}>
        <Icon name="check-circle" size={32} color="#4aa3df" />
        <Text style={styles.modalTitle}>Latest Remarks</Text>
        <Text style={styles.modalText}>{text}</Text>

        <TouchableOpacity style={styles.modalCloseBtn} onPress={onClose}>
          <Text style={styles.modalCloseText}>OK</Text>
        </TouchableOpacity>
      </View>
    </View>
  ) : null;

const ScreenBackground = () => (
  <>
    <Image
      source={require('../asset/image/bg-img.png')}
      style={styles.bgImageFixed}
      resizeMode="cover"
    />
    <View style={styles.overlay} />
  </>
);

/* ================= FORMAT CALL BACK DATE/TIME ================= */
const formatCallBackDateTime = (date, time) => {
  if (!date) return null;

  const d = new Date(date);
  const formattedDate = d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  if (!time) return formattedDate;

  const [h, m] = time.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 || 12;
  const formattedTime = `${hour}:${String(m).padStart(2, '0')} ${ampm}`;

  return `${formattedDate}, ${formattedTime}`;
};

/* ================= CARD ================= */
const FollowCard = ({ data, navigation, setShowRemarks, setRemarksText }) => {
  const remarks = data?.remarks || 'No Remarks Available';
const isBookingDone = data?.active === '5';
// console.log('isBookingDone',isBookingDone,data);

  // open the booking form with the lead's details already filled in
  const openBooking = () => {
    const lead = data?.propertylead;
    const rm = lead?.relationshipManager;
    navigation.navigate(BOOKING_ROUTE, {
      leadId: data?.property_lead_id,
      name: lead?.name,
      phone: lead?.phone,
      email: lead?.email,
      projectId: lead?.project_id ?? lead?.propertyproject?.id,
      locationId: lead?.location_of_property ?? lead?.propertylocation?.id,
      sourceId: lead?.reference ?? lead?.mrreference?.id,
      rmId: lead?.rm_id ?? rm?.usr_id ?? rm?.id,
      rmName: rm ? `${rm.usr_fname} ${rm.usr_lname}` : undefined,
    });
  };

  return (
    <View style={styles.card}>
      {/* Header */}
      <View style={styles.cardHeader}>
        <View style={styles.nameRow}>
          <Text style={styles.name}>{data?.propertylead?.name}</Text>
          <StatusBadge active={data?.active} allowBookingDone={false} />
        </View>

        {/* <Icon
          name="edit"
          size={20}
          color="#00e5ff"
          onPress={() =>
            navigation.navigate('MeetingsEdit', {
              id: data?.property_lead_id,
            })
          }
        /> */}
        {!isBookingDone && (
  <Icon
    name="edit"
    size={20}
    color="#00e5ff"
    onPress={() =>
      navigation.navigate('MeetingsEdit', {
        id: data?.property_lead_id,
      })
    }
  />
)}
      </View>

      {/* Info */}
      <Text style={styles.location}>
        {data?.propertylead?.propertyproject?.project_name} |{' '}
        {data?.propertylead?.propertylocation?.name}
      </Text>

      <View style={styles.rowBetween}>
        <PhoneLink phone={data?.propertylead?.phone} />
      </View>

      <View style={styles.rowBetween}>
        <EmailLink email={data?.propertylead?.email} />
      </View>

      <View style={styles.rowBetween}>
        <View style={styles.leftBox}>
          <Text style={styles.label}>
            Site Visit Date:
            <Text style={styles.value}> {data?.site_visit_date}</Text>
          </Text>
        </View>
        <View style={styles.rightBox}>
          <Text style={styles.label}>
            RM:{' '}
            <Text style={styles.value}>
              {data?.propertylead?.relationshipManager
                ? `${data.propertylead.relationshipManager.usr_fname} ${data.propertylead.relationshipManager.usr_lname}`
                : 'N/A'}
            </Text>
          </Text>
        </View>
      </View>

      {/* Call Back Date & Time */}
      <View style={styles.rowBetween}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>
            Call Back:{' '}
            <Text style={styles.value}>
              {formatCallBackDateTime(
                data?.call_back_date,
                data?.call_back_time,
              ) || 'N/A'}
            </Text>
          </Text>
        </View>
      </View>

      <View style={styles.rowBetween}>
        <Text style={styles.label}>
          Lead Source:{' '}
          <Text style={styles.value}>
            {data?.propertylead?.mrreference?.mrf_name}
          </Text>
        </Text>
      </View>

      <RemarksRow remarks={remarks} />

      <CardFooter
        onViewInteraction={() =>
          navigation.navigate('AllInteractionsScreen', {
            id: data?.property_lead_id,
          })
        }
        onBook={openBooking}
        showBook={data?.propertylead?.active !== '5'}
        status={data?.propertycallstatus?.name}
      />
    </View>
  );
};

/* ================= MAIN SCREEN ================= */
const FollowUpsScreen = () => {
  const navigation = useNavigation();
  const [showRemarks, setShowRemarks] = useState(false);
  const [remarksText, setRemarksText] = useState('');
  const [searchText, setSearchText] = useState('');
  const [showFilterModal, setShowFilterModal] = useState(false);
const [refreshing, setRefreshing] = useState(false);
  const [filters, setFilters] = useState({
    company_id: null,
    rm_id: null,
    fromDate: null,
    toDate: null,
    project: null,
    location: null,
    status: null,
    reference: null,
  });
  const [showFromPicker, setShowFromPicker] = useState(false);
  const [showToPicker, setShowToPicker] = useState(false);
  const [appliedFilters, setAppliedFilters] = useState();

  /* ================= API CALL (Real server-side pagination) ================= */
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading ,refetch} =
    useInfiniteQuery({
      queryKey: ['TodaysFollowUpsandMeetings', appliedFilters],
      queryFn: async ({ pageParam = 1 }) => {
        const res = await api.get('/api/pm/followUpAndMeetingsData', {
          params: {
            page: pageParam,
            limit: 20,
            company_id: filters.company_id || undefined,
            rm_id: filters.rm_id || undefined,
            fromDate: filters.fromDate || undefined,
            toDate: filters.toDate || undefined,
            project: filters.project || undefined,
            location: filters.location || undefined,
            status: filters.status || undefined,
            reference: filters.reference || undefined,
          },
        });
        return res.data.data;
      },
      getNextPageParam: lastPage => {
        const { currentPage, totalPages } = lastPage.pagination || {};
        return currentPage < totalPages ? currentPage + 1 : undefined;
      },
      initialPageParam: 1,
      staleTime: 1000 * 60 * 5, // 5 minute porjonto data "fresh" dhora hobe, tai back kore ashle abar sob page refetch hobe na
      gcTime: 1000 * 60 * 10, // 10 minute cache-e thakbe, screen unmount hoyeo data muche jabe na
      refetchOnMount: false, // screen a re-focus/re-mount hole auto refetch bondho
    });

  // সব pages থেকে followUps ও meetings flatten করা হচ্ছে
  const followUps = data?.pages?.flatMap(page => page.todays_followUps) || [];
  const meetings = data?.pages?.flatMap(page => page.todays_meetings) || [];

  // Total record count reported by the server (last page carries the latest total)
  const lastPagePagination = data?.pages?.[data.pages.length - 1]?.pagination;
  const totalFollowUpsCount =
    lastPagePagination?.total ??
    lastPagePagination?.totalRecords ??
    lastPagePagination?.totalCount ??
    null;

  const filteredfollowUps = followUps.filter(item => {
    const name = item?.propertylead?.name?.toLowerCase() || '';
    const phone = item?.propertylead?.phone || '';
    const email = item?.propertylead?.email?.toLowerCase() || '';
    const project =
      item?.propertylead?.propertyproject?.project_name?.toLowerCase() || '';
    const remarks = (item?.remarks || 'no remarks available').toLowerCase();
    const search = searchText.toLowerCase();

    return (
      name.includes(search) ||
      phone.includes(search) ||
      email.includes(search) ||
      project.includes(search) ||
      remarks.includes(search)
    );
  });

  const { data: AllProperty } = useQuery({
    queryKey: ['AllProperty'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllPropertyLocation');
      return res.data.data;
    },
    staleTime: 1000 * 60 * 10, // filter dropdown data ghono ghono change hoy na, tai 10 minute cache rakha hocche
  });

  // Fetch RMs
  const { data: allRmList = [] } = useQuery({
    queryKey: ['allRMList'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllRM');
      return res?.data?.data;
    },
    staleTime: 1000 * 60 * 10,
  });

  // Fetch Projects
  const { data: projectList = [] } = useQuery({
    queryKey: ['project'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllPropertyProjects');
      return res.data.data || [];
    },
    staleTime: 1000 * 60 * 10,
  });

  // Fetch Lead Sources (MR References)
  const { data: mrReferenceList = [] } = useQuery({
    queryKey: ['mrReferenceList'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllMrReferences', {
        params: { limit: 'all' },
      });
      return res.data.data || [];
    },
    staleTime: 1000 * 60 * 10,
  });

  /* ================= DATA MAPPING ================= */
  const Property = AllProperty?.map(item => ({
    label: item.name,
    value: item.id,
  }));
  const Rm = allRmList?.map(item => ({ label: item.name, value: item.id }));
  const projectOptions = projectList?.map(item => ({
    label: item.project_name,
    value: item.id,
  }));
  const leadSourceOptions = mrReferenceList?.map(item => ({
    label: item.mrf_name,
    value: item.id,
  }));

  const LeadStatus = [
    { label: 'Active', value: '1' },
    { label: 'Inactive', value: '2' },
    { label: 'Booking Done', value: '5' },
  ];

  /* ================= HANDLERS ================= */
  const onChange = (key, value) => {
    setFilters(prev => ({ ...prev, [key]: value }));
  };

  const applyFilter = () => {
    setAppliedFilters(filters);
    setShowFilterModal(false);
  };

  const resetFilters = () => {
    const cleared = {
      company_id: null,
      rm_id: null,
      fromDate: null,
      toDate: null,
      project: null,
      location: null,
      status: null,
      reference: null,
    };

    setFilters(cleared);
    setAppliedFilters(cleared);
    setShowFilterModal(false);
  };

  const [showTopBtn, setShowTopBtn] = useState(false);
  const scrollRef = useRef();
  const scrollToTop = () => {
    scrollRef.current?.scrollToOffset({ offset: 0, animated: true });
  };
const onRefresh = async () => {
  setRefreshing(true);
  try {
    await refetch();
  } finally {
    setRefreshing(false);
  }
};
  return (
    <View style={styles.container}>
      <ScreenBackground />
      <SafeAreaView style={styles.safeArea} edges={['left', 'right']}>
        <StatusBar
          translucent
          backgroundColor="transparent"
          barStyle="light-content"
        />

        <TopBar
          icon="phone-callback"
          title="Remaining / Total Followups"
          onBack={() => navigation.goBack()}
          onFilter={() => setShowFilterModal(true)}
        />

        {/* LIST - FlatList byabohar kora hocche jate sudhu screen a dekha jawa card gulo render hoy (virtualization) */}
        {isLoading ? (
          <View style={styles.centerLoader}>
            <ActivityIndicator size="large" color="#fff" />
          </View>
        ) : (
          <FlatList
            ref={scrollRef}
            data={filteredfollowUps}
            contentContainerStyle={styles.listContent}
            keyExtractor={(visit, i) =>
              visit?.id != null ? `followup-${visit.id}` : `followup-idx-${i}`
            }
            renderItem={({ item }) => (
              <FollowCard
                data={item}
                setShowRemarks={setShowRemarks}
                setRemarksText={setRemarksText}
                navigation={navigation}
              />
            )}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={
              <>
                <View style={styles.searchContainer}>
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
                      clearButtonMode="while-editing"
                    />
                  </View>
                </View>

                {/* COUNT + MISSED FOLLOWUPS BUTTON */}
                <View style={styles.countRow}>
                  <Text style={styles.countText}>
                    Showing {filteredfollowUps?.length || 0}
                    {totalFollowUpsCount != null
                      ? ` of ${totalFollowUpsCount}`
                      : ''}{' '}
                    Follow Ups
                  </Text>

                  <TouchableOpacity
                    style={styles.missedBtn}
                    activeOpacity={0.8}
                    onPress={() => navigation.navigate('MissedFollowup')}
                  >
                    <Icon name="notifications-off" size={14} color="#ff8a65" />
                    <Text style={styles.missedBtnText}>Missed Followups</Text>
                    <Icon name="chevron-right" size={16} color="#ff8a65" />
                  </TouchableOpacity>
                </View>
              </>
            }
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Icon
                  name="phone-callback"
                  size={48}
                  color="rgba(255,255,255,0.25)"
                />
                <Text style={styles.empty}>No data found</Text>
              </View>
            }
             refreshControl={
                          <RefreshControl
                            refreshing={refreshing}
                            onRefresh={onRefresh}
                             tintColor="#e3e5e4"
                                  colors={['#000000']}
                                  progressBackgroundColor="#ffffff"
                          />
                        }
            ListFooterComponent={
              isFetchingNextPage ? (
                <View style={{ paddingVertical: 15 }}>
                  <ActivityIndicator size="small" color="#fff" />
                </View>
              ) : (
                <View style={{ height: 100 }} />
              )
            }
            onEndReached={() => {
              if (hasNextPage && !isFetchingNextPage) {
                fetchNextPage();
              }
            }}
            onEndReachedThreshold={0.4}
            onScroll={event => {
              const y = event.nativeEvent.contentOffset.y;
              setShowTopBtn(y > 200);
            }}
            scrollEventThrottle={16}
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={7}
            removeClippedSubviews={true}
          />
        )}

        <RemarksModal
          show={showRemarks}
          text={remarksText}
          onClose={() => setShowRemarks(false)}
        />

        {/* FILTER BOTTOM SHEET */}
        <FilterBottomSheet
          visible={showFilterModal}
          onClose={() => setShowFilterModal(false)}
          onApply={applyFilter}
          onReset={resetFilters}
          renderFields={({ scrollRef: sRef, scrollYRef, kbTopRef }) => {
            const dd = { scrollRef: sRef, scrollYRef, kbTopRef };
            return (
              <>
                <DropdownField
                  label="Property Location"
                  data={Property}
                  placeholder="Select Location"
                  value={filters.location}
                  onChange={value => onChange('location', value)}
                  {...dd}
                />
                <DropdownField
                  label="Lead Source"
                  data={leadSourceOptions}
                  placeholder="Select Lead Source"
                  value={filters.reference}
                  onChange={value => onChange('reference', value)}
                  {...dd}
                />
                <DropdownField
                  label="Relationship Manager"
                  data={Rm}
                  placeholder="Select RM"
                  value={filters.rm_id}
                  onChange={value => onChange('rm_id', value)}
                  {...dd}
                />
                <DropdownField
                  label="Project"
                  data={projectOptions}
                  placeholder="Select Project"
                  value={filters.project}
                  onChange={value => onChange('project', value)}
                  {...dd}
                />
                <DropdownField
                  label="Lead Status"
                  data={LeadStatus}
                  placeholder="Select Status"
                  value={filters.status}
                  onChange={value => onChange('status', value)}
                  {...dd}
                />
              </>
            );
          }}
        />

        {/* TOP BUTTON */}
        {showTopBtn && (
          <TouchableOpacity style={styles.topButton} onPress={scrollToTop}>
            <Icon name="keyboard-arrow-up" size={26} color="#fff" />
          </TouchableOpacity>
        )}
      </SafeAreaView>
    </View>
  );
};

export default FollowUpsScreen;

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
  backIcon: {
    width: 20,
    height: 20,
    tintColor: '#ffffff',
  },
  screenTitle: {
    color: '#ffffff',
    fontSize: 15,
    marginLeft: 6,
    fontWeight: '700',
    flexShrink: 1,
  },

  /* ── List ── */
  listContent: { paddingHorizontal: scale(10), paddingBottom: verticalScale(10) },
  centerLoader: { alignItems: 'center', justifyContent: 'center', marginTop: 40 },
  emptyWrap: { alignItems: 'center', marginTop: 80, gap: 12 },
  empty: { color: 'rgba(255,255,255,0.40)', fontSize: 15 },
  endText: {
    color: 'rgba(255,255,255,0.40)',
    textAlign: 'center',
    paddingVertical: 16,
    fontSize: 12,
  },
  searchContainer: {
    position: 'relative',
    zIndex: 100,
    marginBottom: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#fff',
    padding: 0,
    marginLeft: 8,
  },

  /* ── Count row + Missed Followups button ── */
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  countText: {
    color: '#ffb300',
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 1,
  },
  missedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,138,101,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,138,101,0.35)',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  missedBtnText: { color: '#ff8a65', fontSize: 11.5, fontWeight: '600' },

  /* ── Card ── */
  card: {
    backgroundColor: 'rgba(4, 35, 70, 0.62)',
    borderRadius: 4,
    padding: 12,
    marginBottom: 10,
    borderLeftWidth: 4,
    borderLeftColor: '#52c97c',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    flexWrap: 'wrap',
    marginRight: 8,
  },
  name: { color: '#ffffff', fontSize: 15, fontWeight: '600', flexShrink: 1 },
  activeBadge: {
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginLeft: 6,
  },
  activeText: { fontSize: 11, fontWeight: '600' },
  phoneText: {
    color: '#4FC3F7',
    backgroundColor: 'rgba(20,130,204,0.10)',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
    fontWeight: '600',
    fontSize: 11.5,
  },
  location: {
    color: '#4FC3F7',
    marginTop: 2,
    fontSize: 12,
    flexWrap: 'wrap',
    lineHeight: 16,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 5,
    gap: 6,
    flexWrap: 'wrap',
  },
  leftBox: { flex: 1, minWidth: 0 },
  rightBox: { flex: 1, minWidth: 0 },
  label: { fontSize: 11.5, color: '#afaea5', lineHeight: 18 },
  value: { color: '#ffffff', fontSize: 11.5, flexShrink: 1 },
  emailText: {
    color: '#4FC3F7',
    textDecorationLine: 'underline',
    fontWeight: '500',
    fontSize: 11.5,
  },
  remarksRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 5,
    gap: 5,
  },
  remarksCardText: {
    fontSize: 11.5,
    color: '#ffffff',
    lineHeight: 18,
  },
  readMore: {
    color: '#4FC3F7',
    fontWeight: '600',
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    gap: 6,
  },
  footerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    flexWrap: 'wrap',
    gap: 6,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    backgroundColor: '#00cfff18',
    borderWidth: 1,
    borderColor: '#00cfff40',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  buttonText: { color: '#00cfff', fontSize: 11, fontWeight: '600' },
  // Book button: filled, so it stands out from "View Interaction"
  bookButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#4aa3df',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    elevation: 3,
    shadowColor: '#1d6fe0',
    shadowOpacity: 0.5,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  bookButtonText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  completed: {
    color: '#afaea5',
    fontSize: 11.5,
    flexShrink: 1,
    textAlign: 'right',
  },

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

  /* ── Remarks modal ── */
  modalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCard: {
    width: '88%',
    maxHeight: SCREEN_HEIGHT * 0.72,
    backgroundColor: '#21283a',
    borderWidth: 1,
    borderColor: '#39415a',
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 18,
    alignItems: 'center',
  },
  modalTitle: {
    color: '#e6ebf2',
    fontSize: 18,
    marginBottom: 10,
    fontWeight: '700',
  },
  modalText: { color: '#c3cbdb', textAlign: 'center', marginBottom: 15 },
  modalCloseBtn: {
    backgroundColor: '#1e9ce8',
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
  },
  modalCloseText: { color: '#ffffff', fontWeight: '600', fontSize: 15 },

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