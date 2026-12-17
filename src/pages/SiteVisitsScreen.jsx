// SiteVisitsScreen.js
// Fixes: Monthly (and every dashboard range) now loads correctly
//  - filters/appliedFilters start with the dashboard dates
//  - re-applies filters whenever the dashboard sends new route params
//  - fetch uses appliedFilters (not unapplied filters)
//  - date strings from the dashboard are normalised to YYYY-MM-DD
//  - date picker no longer shifts the day (timezone bug)
// New: every card has a "Book" button that opens BookingFormScreen
//  with the lead's details already filled in.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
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
import { useQuery } from '@tanstack/react-query';
import DateTimePicker from '@react-native-community/datetimepicker';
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

// Name of the booking form screen in your navigator.
// Register it like:  <Stack.Screen name="BookingFormScreen" component={BookingFormScreen} />
const BOOKING_FORM_ROUTE = 'BookingFormScreen';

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

/* ================= INLINE DROPDOWN ================= */
const ITEM_H = 42;
const SEARCH_H = 44;
const MAX_LIST_H = 220;
const FIELD_TOP_OFFSET = Platform.OS === 'ios' ? 280 : 200;

const DropdownField = ({
  label,
  data,
  value,
  onChange,
  error,
  scrollRef,
  scrollYRef,
  placeholder,
}) => {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [search, setSearch] = useState('');
  const heightAnim = useRef(new Animated.Value(0)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const wrapRef = useRef(null);
  const justOpened = useRef(false);

  const options = data || [];
  const selected = options.find(o => o.value === value);

  const filtered = options.filter(o =>
    String(o.label ?? '')
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const contentH = filtered.length === 0 ? 48 : filtered.length * ITEM_H;
  const targetH = Math.min(SEARCH_H + contentH, MAX_LIST_H);

  const scrollFieldIntoView = () => {
    if (!wrapRef.current || !scrollRef?.current) return;
    wrapRef.current.measureInWindow((x, y) => {
      const delta = y - FIELD_TOP_OFFSET;
      if (delta > 0) {
        scrollRef.current.scrollTo({
          y: (scrollYRef?.current || 0) + delta,
          animated: true,
        });
      }
    });
  };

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
          scrollFieldIntoView();
        }
      } else {
        setMounted(false);
        setSearch('');
        DeviceEventEmitter.emit('toggleBottomNav', true);
      }
    });
  }, [open, targetH]);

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
    <View ref={wrapRef} collapsable={false} style={styles.field}>
      {label ? <Text style={styles.inputLabel}>{label}</Text> : null}

      {/* Trigger */}
      <TouchableOpacity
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
              returnKeyType="search"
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
          {/* <Icon name="book-online" size={13} color="#ffffff" /> */}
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

  const [kbHeight, setKbHeight] = useState(0);

  const scrollRef1 = useRef(null);
  const scrollYRef = useRef(0);

  useEffect(() => {
    const showEvt =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvt, e =>
      setKbHeight(e.endCoordinates.height),
    );
    const hideSub = Keyboard.addListener(hideEvt, () => setKbHeight(0));

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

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
      setKbHeight(0);

      if (finished) {
        setModalMounted(false);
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

      <View
        style={[styles.kavWrapper, { paddingBottom: kbHeight }]}
        pointerEvents="box-none"
      >
        <Animated.View
          style={[
            styles.sheet,
            {
              maxHeight: Math.max(SCREEN_HEIGHT * 0.9 - kbHeight, 320),
              transform: [{ translateY }],
            },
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
              paddingBottom: Math.max(insets.bottom, 0) + 24,
            }}
            {...scrollPan.panHandlers}
          >
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter Leads</Text>
            </View>

            {renderFields({ scrollRef: scrollRef1, scrollYRef })}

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

/* ================= CARD ================= */
const SiteCard = ({ data, navigation, setShowRemarks, setRemarksText }) => {
  const remarks = data?.remarks || 'No Remarks Available';
  const lead = data?.propertylead;

  // Opens the booking form with the lead's details already filled in.
  const openBookingForm = () => {
    navigation.navigate(BOOKING_FORM_ROUTE, {
      leadId: data?.property_lead_id,
      name: lead?.name || '',
      phone: lead?.phone || '',
      email: lead?.email || '',
      projectId: lead?.propertyproject?.id ?? null,
      projectName: lead?.propertyproject?.project_name || '',
      locationId: lead?.propertylocation?.id ?? null,
      locationName: lead?.propertylocation?.name || '',
      rmId: lead?.relationshipManager?.id ?? null,
      rmName: lead?.relationshipManager
        ? `${lead.relationshipManager.usr_fname} ${lead.relationshipManager.usr_lname}`
        : '',
      sourceName: lead?.mrreference?.mrf_name || '',
    });
  };
const isBookingDone = lead?.active === '5';
  return (
    <View style={styles.card}>
      {/* Header */}
      <View style={styles.cardHeader}>
        <View style={styles.nameRow}>
          <Text style={styles.name}>{data?.propertylead?.name}</Text>
          <StatusBadge active={data?.propertylead?.active} />
        </View>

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
        {data?.propertylead?.propertylocation?.name || 'NA'}
      </Text>

      <View style={styles.rowBetween}>
        <PhoneLink phone={data?.propertylead?.phone} />
        <Text style={styles.label}>
          Site Visit Date:
          <Text style={styles.value}> {data?.site_visit_date}</Text>
        </Text>
      </View>

      <View style={styles.rowBetween}>
        <EmailLink email={data?.propertylead?.email} />
      </View>

      <View style={styles.rowBetween}>
        <Text style={styles.label}>
          RM:{' '}
          <Text style={styles.value}>
            {data?.propertylead?.relationshipManager
              ? `${data.propertylead.relationshipManager.usr_fname} ${data.propertylead.relationshipManager.usr_lname}`
              : 'N/A'}
          </Text>
        </Text>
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
        onBook={openBookingForm}
        showBook={data?.propertylead?.active !== '5'}
        status={data?.propertycallstatus?.name}
      />
    </View>
  );
};

/* ================= RANGE FROM DASHBOARD ================= */
const fmtLocal = d =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;

// Accepts "2026-10-29", "29-10-2026", "29/10/2026", "2026-10-29T00:00:00Z"
// and always returns "YYYY-MM-DD" (or null if it cannot be understood).
const normalizeISO = v => {
  if (!v) return null;
  const str = String(v).trim();

  // YYYY-MM-DD (optionally followed by time)
  let m = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }

  // DD-MM-YYYY or DD/MM/YYYY
  m = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) {
    return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }

  return null;
};

// Dashboard range -> [fromDate, toDate] for the site-visit date filter.
// If the dashboard card sent exact from/to dates, those are used as they are.
const rangeToDates = (range, from, to) => {
  const f = normalizeISO(from);
  const t = normalizeISO(to);
  if (f && t) return [f, t]; // exact dates the card is showing

  const now = new Date();
  switch (range) {
    case 'today':
      return [fmtLocal(now), fmtLocal(now)];
    case 'custom':
      return [f || null, t || null];
    case 'weekly': {
      // current week, Monday to Sunday
      const mon = new Date(now);
      mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      const sun = new Date(mon);
      sun.setDate(mon.getDate() + 6);
      return [fmtLocal(mon), fmtLocal(sun)];
    }
    case 'monthly':
      // matches the dashboard label: 01 Jan of this year to today
      return [`${now.getFullYear()}-01-01`, fmtLocal(now)];
    default:
      // till_date or opened without params: no date filter
      return [null, null];
  }
};

const EMPTY_FILTERS = {
  company_id: null,
  rm_id: null,
  fromDate: null,
  toDate: null,
  project: null,
  location: null,
  status: null,
  lead_source: null,
  siteVisitFromDate: null,
  siteVisitToDate: null,
};

/* ================= MAIN SCREEN ================= */
const SiteVisitsScreen = ({ route }) => {
  const navigation = useNavigation();

  // sent by the dashboard View button
  const { range, period, from, to } = route?.params || {};
  const [initFrom, initTo] = rangeToDates(range, from, to);
const [refreshing, setRefreshing] = useState(false);
  const initialFilters = {
    ...EMPTY_FILTERS,
    siteVisitFromDate: initFrom,
    siteVisitToDate: initTo,
  };

  const [showRemarks, setShowRemarks] = useState(false);
  const [remarksText, setRemarksText] = useState('');
  const [searchText, setSearchText] = useState('');
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [filters, setFilters] = useState(initialFilters);
  // starts with the dashboard dates so the very first fetch is already filtered
  const [appliedFilters, setAppliedFilters] = useState(initialFilters);
  const [showTopBtn, setShowTopBtn] = useState(false);
  const [page, setPage] = useState(1);
  const [allData, setAllData] = useState([]);
  const [hasMore, setHasMore] = useState(true);
  const [isFetchingMore, setIsFetchingMore] = useState(false);
  const [showFromPicker, setShowFromPicker] = useState(false);
  const [showToPicker, setShowToPicker] = useState(false);
  const [pagination, setPagination] = useState(null);

  // When the dashboard sends new params (View pressed again with another
  // period) the screen may already be mounted, so re-apply the new dates.
  const firstParamsRun = useRef(true);
  useEffect(() => {
    if (firstParamsRun.current) {
      firstParamsRun.current = false;
      return;
    }
    const [f, t] = rangeToDates(range, from, to);
    const next = { ...EMPTY_FILTERS, siteVisitFromDate: f, siteVisitToDate: t };
    setFilters(next);
    setAppliedFilters(next);
  }, [range, period, from, to]);

  const fetchSiteVisits = async (pageNum = 1, reset = false) => {
    if (isFetchingMore && !reset) return;
    setIsFetchingMore(true);

    const f = appliedFilters || filters;

    try {
      const res = await api.get('/api/pm/siteVisitAndBookingsData', {
        params: {
          search: searchText || undefined,
          company_id: f.company_id || undefined,
          rm_id: f.rm_id || undefined,
          fromDate: f.fromDate || undefined,
          toDate: f.toDate || undefined,
          project: f.project || undefined,
          location: f.location || undefined,
          status: f.status || undefined,
          reference: f.lead_source || undefined,
          siteVisitFromDate: f.siteVisitFromDate || undefined,
          siteVisitToDate: f.siteVisitToDate || undefined,
          page: pageNum,
        },
      });
      const newData = res.data.data?.site_visits_till_dates || [];
      const totalPages = res.data.data?.pagination?.total_pages || 1;
      const paginationData = res.data.data?.pagination;

      setPagination(paginationData);
      setAllData(prev => (reset ? newData : [...prev, ...newData]));
      setHasMore(pageNum < totalPages);
      setPage(pageNum);
    } catch (e) {
      console.log('fetch error', e);
    } finally {
      setIsFetchingMore(false);
    }
  };
const onRefresh = useCallback(async () => {
  setRefreshing(true);
  try {
    await fetchSiteVisits(1, true);
  } finally {
    setRefreshing(false);
  }
}, [fetchSiteVisits]);
  // Initial load & filter change
  const [isLoading, setIsLoading] = useState(false);
  useEffect(() => {
    setIsLoading(true);
    setAllData([]);
    setPage(1);
    setHasMore(true);
    fetchSiteVisits(1, true).finally(() => setIsLoading(false));
  }, [appliedFilters]);

  const siteVisits = allData;

  const totalRecords = pagination?.total_records;
  const startEntry = allData.length > 0 ? 1 : 0;
  const endEntry = allData.length;

  const filteredSiteVisits = siteVisits.filter(item => {
    const name = item?.propertylead?.name?.toLowerCase() || '';
    const phone = item?.propertylead?.phone || '';
    const email = item?.propertylead?.email?.toLowerCase() || '';
    const project =
      item?.propertylead?.propertyproject?.project_name?.toLowerCase() || '';
    const search = searchText.toLowerCase();

    return (
      name.includes(search) ||
      phone.includes(search) ||
      email.includes(search) ||
      project.includes(search)
    );
  });
  const scrollRef = useRef();

  const onDateChange = (event, selectedDate, key) => {
    if (key === 'siteVisitFromDate') {
      setShowFromPicker(false);
    } else if (key === 'siteVisitToDate') {
      setShowToPicker(false);
    }

    if (event.type === 'dismissed' || !selectedDate) return;

    // local date (toISOString shifts the day for UTC+ timezones like India)
    const date = fmtLocal(selectedDate);

    setFilters(prev => ({
      ...prev,
      [key]: date,
    }));
  };

  const { data: AllProperty } = useQuery({
    queryKey: ['AllProperty'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllPropertyLocation');
      return res.data.data;
    },
  });

  // Fetch RMs
  const { data: allRmList = [] } = useQuery({
    queryKey: ['allRMList'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllRM');
      return res?.data?.data;
    },
  });

  // Fetch Projects
  const { data: projectList = [] } = useQuery({
    queryKey: ['project'],
    queryFn: async () => {
      const res = await api.get('/api/pm/getAllPropertyProjects');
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
    setAppliedFilters({ ...filters });
    setShowFilterModal(false);
  };

  const resetFilters = () => {
    const cleared = { ...EMPTY_FILTERS };

    setFilters(cleared);
    setAppliedFilters(cleared);
    setShowFilterModal(false);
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
          icon="place"
          title={period ? `Site-Visits · ${period}` : 'Site-Visits'}
          onBack={() => navigation.goBack()}
          onFilter={() => setShowFilterModal(true)}
        />

        {/* LIST */}
        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          onScroll={e => {
            const { layoutMeasurement, contentOffset, contentSize } =
              e.nativeEvent;
            const y = contentOffset.y;
            setShowTopBtn(y > 200);

            // Infinite scroll trigger
            const isNearBottom =
              layoutMeasurement.height + y >= contentSize.height - 200;
            if (isNearBottom && hasMore && !isFetchingMore && !isLoading) {
              fetchSiteVisits(page + 1);
            }
          }}
          scrollEventThrottle={16}
                    refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                 tintColor="#e3e5e4"
                      colors={['#000000']}
                      progressBackgroundColor="#ffffff"
              />
            }
        >
          {/* SEARCH */}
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

          {/* COUNT */}
          {totalRecords != null && (
            <Text style={styles.countText}>
              Showing {startEntry} to {endEntry} of {totalRecords} entries
            </Text>
          )}

          {/* CARDS */}
          {isLoading ? (
            <View style={styles.centerLoader}>
              <ActivityIndicator size="large" color="#fff" />
            </View>
          ) : filteredSiteVisits?.length > 0 ? (
            filteredSiteVisits.map((visit, i) => (
              <SiteCard
                key={`${visit.id}-${i}`}
                data={visit}
                navigation={navigation}
                setShowRemarks={setShowRemarks}
                setRemarksText={setRemarksText}
              />
            ))
          ) : (
            <View style={styles.emptyWrap}>
              <Icon name="place" size={48} color="rgba(255,255,255,0.25)" />
              <Text style={styles.empty}>No data found</Text>
            </View>
          )}

          {!hasMore && allData.length > 0 && (
            <Text style={styles.endText}>All data has been viewed ✓</Text>
          )}

          <View style={{ height: 100 }} />
        </ScrollView>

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
          renderFields={({ scrollRef: sRef, scrollYRef }) => (
            <>
              <DropdownField
                label="Lead Source"
                data={leadSourceOptions}
                placeholder="Select"
                value={filters.lead_source}
                onChange={value => onChange('lead_source', value)}
                scrollRef={sRef}
                scrollYRef={scrollYRef}
              />
              <DropdownField
                label="Property Location"
                data={Property}
                placeholder="Select"
                value={filters.location}
                onChange={value => onChange('location', value)}
                scrollRef={sRef}
                scrollYRef={scrollYRef}
              />
              <DropdownField
                label="RM"
                data={Rm}
                placeholder="Select"
                value={filters.rm_id}
                onChange={value => onChange('rm_id', value)}
                scrollRef={sRef}
                scrollYRef={scrollYRef}
              />
              <DropdownField
                label="Project"
                data={projectOptions}
                placeholder="Select"
                value={filters.project}
                onChange={value => onChange('project', value)}
                scrollRef={sRef}
                scrollYRef={scrollYRef}
              />
              <DropdownField
                label="Lead Status"
                data={LeadStatus}
                placeholder="Select"
                value={filters.status}
                onChange={value => onChange('status', value)}
                scrollRef={sRef}
                scrollYRef={scrollYRef}
              />

              <View style={styles.dateRow}>
                <View style={{ width: '48%' }}>
                  <InputField
                    label="Site Visit From Date"
                    placeholder="YYYY-MM-DD"
                    icon="calendar-today"
                    value={filters.siteVisitFromDate}
                    onPress={() => setShowFromPicker(true)}
                  />
                </View>
                <View style={{ width: '48%' }}>
                  <InputField
                    label="Site Visit To Date"
                    placeholder="YYYY-MM-DD"
                    icon="calendar-today"
                    value={filters.siteVisitToDate}
                    onPress={() => setShowToPicker(true)}
                  />
                </View>
              </View>

              {showFromPicker && (
                <DateTimePicker
                  value={
                    filters.siteVisitFromDate
                      ? new Date(`${filters.siteVisitFromDate}T00:00:00`)
                      : new Date()
                  }
                  mode="date"
                  display="default"
                  onChange={(e, d) => onDateChange(e, d, 'siteVisitFromDate')}
                />
              )}
              {showToPicker && (
                <DateTimePicker
                  value={
                    filters.siteVisitToDate
                      ? new Date(`${filters.siteVisitToDate}T00:00:00`)
                      : new Date()
                  }
                  mode="date"
                  display="default"
                  onChange={(e, d) => onDateChange(e, d, 'siteVisitToDate')}
                />
              )}
            </>
          )}
        />

        {/* TOP BUTTON */}
        {showTopBtn && (
          <TouchableOpacity
            style={styles.topButton}
            onPress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
          >
            <Icon name="keyboard-arrow-up" size={26} color="#fff" />
          </TouchableOpacity>
        )}
      </SafeAreaView>
    </View>
  );
};

export default SiteVisitsScreen;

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
  countText: {
    color: '#ffb300',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
  },

  /* ── Card ── */
  card: {
    backgroundColor: 'rgba(4, 35, 70, 0.62)',
    borderRadius: 4,
    padding: 12,
    marginBottom: 10,
    borderLeftWidth: 4,
    borderLeftColor: '#ffb85d',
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
    color: '#8A90B4',
    fontSize: 11,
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
    marginTop: 4,
    backgroundColor: '#2b3348',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#39415a',
    overflow: Platform.OS === 'ios' ? 'visible' : 'hidden',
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