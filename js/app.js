(function () {
  'use strict';

  const script = document.currentScript;
  const referencePath = script?.dataset.reference || './data/db.json';
  const adoptionsPath = script?.dataset.adoptions;
  const readingsPath = script?.dataset.readings;
  let readings = {};
  let sources = {};
  let ready = false;
  let allRecords = [];
  let filteredRecords = [];
  let reverseSearch;
  let cardPreviewEnabled = false;

  const state = {
    keyword: '',
    normalizedKeyword: '',
    prefecture: '',
    schoolType: 'all'
  };

  const ELEM_ORDER = [
    '英語', '算数', '国語', '理科', '社会',
  ];

  const JHS_ORDER = [
    '英語', '数学', '国語', '理科', '地理', '歴史', '公民',
  ];

  const PUBLISHER_LABELS = {
    東書: '東京書籍',
    教出: '教育出版',
    光村: '光村図書',
    開隆堂: '開隆堂出版',
    日文: '日本文教出版',
    学図: '学校図書',
    大日本: '大日本図書',
    信教: '信州教育出版社',
    数研: '数研出版',
    帝国: '帝国書院',
    山川: '山川出版社',
    令書: '令和書籍'
  };

  // 県の私立学校名簿などで設置区分を確認した、校名に「私立」が付かない学校。
  const PRIVATE_SCHOOL_NAMES = new Set([
    'ぐんま国際アカデミー初等部',
    'ぐんま国際アカデミー中等部',
    '幕張インターナショナルスクール',
    'LCA国際小学校'
  ]);

  const SCHOOL_OWNER_PREFIX = /^(市立|区立|町立|村立|組合立|都立|道立|府立|県立|私立|国立)\s+/u;

  const ESTABLISHMENT_BADGES = {
    公立: { group: 'public', order: 0 },
    市立: { group: 'public', order: 0 },
    区立: { group: 'public', order: 0 },
    町立: { group: 'public', order: 0 },
    村立: { group: 'public', order: 0 },
    組合立: { group: 'public', order: 0 },
    都立: { group: 'prefectural', order: 1 },
    道立: { group: 'prefectural', order: 1 },
    府立: { group: 'prefectural', order: 1 },
    県立: { group: 'prefectural', order: 1 },
    私立: { group: 'private', order: 2 },
    国立: { group: 'private', order: 3 },
    国私立: { group: 'private', order: 4 }
  };

  const PREFECTURE_REGIONS = new Map(Object.entries({
    hokkaido: ['北海道'],
    tohoku: ['青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県'],
    kanto: ['茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県'],
    koshinetsu: ['新潟県', '山梨県', '長野県'],
    hokuriku: ['富山県', '石川県', '福井県'],
    tokai: ['岐阜県', '静岡県', '愛知県', '三重県'],
    kinki: ['滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県'],
    chugoku: ['鳥取県', '島根県', '岡山県', '広島県', '山口県'],
    shikoku: ['徳島県', '香川県', '愛媛県', '高知県'],
    kyushu: ['福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県']
  }).flatMap(([region, prefectures]) => prefectures.map(prefecture => [prefecture, region])));

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startApp);
  } else {
    startApp();
  }

  function startApp() {
    bindEvents();
    cardPreviewEnabled = bindCardPreview();
    const reversePanel = document.getElementById('reverseSearch');
    if (reversePanel) reverseSearch = bindReverseSearch(reversePanel);
    loadDB();
  }

  function bindCardPreview() {
    const dialog = document.getElementById('cardPreview');
    if (typeof dialog?.showModal !== 'function') return false;

    const desktop = window.matchMedia('(min-width: 769px) and (hover: hover) and (pointer: fine)');
    const results = document.getElementById('results');
    const content = dialog.querySelector('.card-preview-content');
    let opener;
    let backdropPressed = false;

    results.addEventListener('click', event => {
      const trigger = event.target.closest('.card-preview-trigger');
      if (!trigger || !desktop.matches || dialog.open) return;

      const card = trigger.closest('.card').cloneNode(true);
      card.querySelector('.card-preview-trigger').remove();
      card.querySelector('.card-title').id = 'cardPreviewTitle';
      content.replaceChildren(card);
      opener = trigger;
      dialog.showModal();
    });

    dialog.addEventListener('pointerdown', event => {
      backdropPressed = event.target === dialog;
    });
    dialog.addEventListener('click', event => {
      if (backdropPressed && event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
      content.replaceChildren();
      backdropPressed = false;
      if (desktop.matches) opener?.focus({ preventScroll: true });
      opener = null;
    });
    desktop.addEventListener('change', () => {
      if (!desktop.matches && dialog.open) dialog.close();
    });

    return true;
  }

  function bindReverseSearch(panel) {
    const forwardPanel = document.getElementById('forwardSearch');
    const forwardButton = document.getElementById('forwardMode');
    const reverseButton = document.getElementById('reverseMode');
    const level = document.getElementById('reverseLevel');
    const subject = document.getElementById('reverseSubject');
    const publisher = document.getElementById('reversePublisher');
    const resultInfo = document.getElementById('reverseResultInfo');
    const results = document.getElementById('reverseResults');
    let eligibleRecords = [];
  
    function showMode(reverse) {
      forwardPanel.hidden = reverse;
      panel.hidden = !reverse;
      forwardButton.setAttribute('aria-pressed', String(!reverse));
      reverseButton.setAttribute('aria-pressed', String(reverse));
    }
  
    function subjectPublisher(record, subjectName) {
      const key = level.value;
      if (!record[key + 'Adoption']) return '';
      return record[key][subjectName]?.publisher || '';
    }
  
    function updateSubjects() {
      const names = new Set();
      for (const record of eligibleRecords) {
        const key = level.value;
        if (!record[key + 'Adoption']) continue;
        for (const [name, value] of Object.entries(record[key])) {
          if (value.publisher) names.add(name);
        }
      }
      const entries = [...names].map(name => [name, formatSubjectLabel(name)]);
      const options = sortSubjectEntries(entries, level.value === 'junior');
      setOptions(subject, options);
      updatePublishers();
    }
  
    function updatePublishers() {
      const values = new Set();
      for (const record of eligibleRecords) {
        const value = subjectPublisher(record, subject.value);
        if (value) values.add(value);
      }
      const options = [...values].map(value => [value, PUBLISHER_LABELS[value] || value])
        .sort((a, b) => a[1].localeCompare(b[1], 'ja'));
      setOptions(publisher, options, '出版社を選択');
      renderMatches();
    }
  
    function setOptions(select, options, placeholder) {
      const previous = select.value;
      const placeholderHtml = placeholder ? `<option value="">${escapeHtml(placeholder)}</option>` : '';
      select.innerHTML = placeholderHtml + options.map(([value, label]) =>
        `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join('');
      select.value = options.some(([value]) => value === previous)
        ? previous
        : placeholder ? '' : options[0]?.[0] || '';
      select.disabled = options.length === 0;
    }
  
    function renderMatches() {
      if (!publisher.value) {
        resultInfo.textContent = '出版社を選ぶと、該当する都道府県が表示されます。';
        results.innerHTML = '';
        return;
      }

      const prefectures = new Map();
      for (const record of eligibleRecords) {
        if (subjectPublisher(record, subject.value) !== publisher.value) continue;
        if (!prefectures.has(record.prefecture)) {
          prefectures.set(record.prefecture, { areas: new Map(), schools: new Map() });
        }
        const group = prefectures.get(record.prefecture);
        const locationKey = readingKey(record.location);
        if (record.schoolName) {
          const name = record.schoolName.replace(/^私立\s+/u, '');
          const key = locationKey + '|' + schoolReadingKey(record.schoolName);
          if (!group.schools.has(key)) group.schools.set(key, { name, location: record.location.replace(/^【|】$/gu, '') });
        } else if (!group.areas.has(locationKey)) {
          group.areas.set(locationKey, { name: record.location });
        }
      }

      const groups = [...prefectures.values()];
      const totals = {
        areas: groups.reduce((count, group) => count + group.areas.size, 0),
        schools: groups.reduce((count, group) => count + group.schools.size, 0)
      };
      resultInfo.textContent = groups.length
        ? prefectures.size + '都道府県・' + formatReverseCounts(totals.areas, totals.schools)
        : '該当する市区町村・採択地区や私立学校はありません。';
      results.innerHTML = [...prefectures].map(([prefecture, group]) => renderPrefecture(prefecture, group)).join('');
    }

    function formatReverseCounts(areas, schools) {
      return '公立 ' + areas.toLocaleString('ja-JP') + '地域・私立 ' + schools.toLocaleString('ja-JP') + '校';
    }

    function renderPrefecture(prefecture, { areas, schools }) {
      return '<details class="reverse-prefecture">' +
        '<summary>' + escapeHtml(prefecture) + ' <span class="reverse-count">' +
        formatReverseCounts(areas.size, schools.size) + '</span></summary>' +
        renderGroup('公立の市区町村・採択地区', areas) +
        renderGroup('私立学校', schools) +
        '</details>';
    }

    function renderGroup(label, entries) {
      if (!entries.size) return '';
      const items = [...entries.values()].map(({ name, location }) =>
        '<li><span>' + escapeHtml(name) + '</span>' +
        (location ? '<span class="reverse-location">' + escapeHtml(location) + '</span>' : '') +
        '</li>').join('');
      return '<section class="reverse-group"><h3>' + escapeHtml(label) + '</h3>' +
        '<ul class="reverse-list">' + items + '</ul></section>';
    }

    forwardButton.addEventListener('click', () => showMode(false));
    reverseButton.addEventListener('click', () => showMode(true));
    level.addEventListener('change', updateSubjects);
    subject.addEventListener('change', updatePublishers);
    publisher.addEventListener('change', renderMatches);
  
    return {
      load(records) {
        eligibleRecords = records.filter(record => record.prefecture && hasConfirmedAdoption(record) &&
          ((record.schoolType === '公立' && !record.schoolName && record.location) || isPrivateSchool(record)));
        if (!eligibleRecords.length) {
          resultInfo.textContent = '逆引きできる2027年度の採択データがありません。';
          return;
        }
        level.disabled = false;
        updateSubjects();
      },
      showError() {
        resultInfo.textContent = '採択データを読み込めませんでした。ページを再読み込みしてください。';
      }
    };
  }

  function isPrivateSchool(record) {
    return record.schoolType === '国私立' && record.establishment === '私立';
  }

  function bindEvents() {
    const searchInput = document.getElementById('searchInput');
    const prefSelect = document.getElementById('prefSelect');
    const filterButtons = document.querySelectorAll('.filter-btn[data-filter]');

    if (searchInput) {
      searchInput.addEventListener('input', function (e) {
        state.keyword = normalizeText(e.target.value).toLowerCase();
        state.normalizedKeyword = normalizeSearch(state.keyword);
        applyFilters();
      });
    }

    if (prefSelect) {
      prefSelect.addEventListener('change', function (e) {
        state.prefecture = normalizeText(e.target.value);
        applyFilters();
      });
    }

    filterButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        filterButtons.forEach(function (btn) {
          const active = btn === button;
          btn.classList.toggle('active', active);
          if (adoptionsPath) btn.setAttribute('aria-pressed', String(active));
        });
        state.schoolType = button.dataset.filter || 'all';
        applyFilters();
      });
    });
  }

  async function loadDB() {
    setResultInfo('データを読み込み中...');

    try {
      const [rawDB, edition, readingIndex] = await Promise.all([
        loadJson(referencePath),
        adoptionsPath ? loadJson(adoptionsPath) : Promise.resolve(null),
        loadReadings()
      ]);
      if (adoptionsPath && (!isPlainObject(edition) || !isPlainObject(edition.sources) ||
        !isPlainObject(edition.records) || !Array.isArray(edition.additions))) {
        throw new Error('2027年度の採択データの形式を確認してください');
      }

      window.DB = rawDB;
      sources = edition ? edition.sources : {};
      readings = readingIndex;
      const baselineRecords = normalizeDB(rawDB, edition ? edition.records : {});
      const addedRecords = edition ? normalizeDB(edition.additions, edition.records) : [];
      allRecords = baselineRecords.concat(addedRecords)
        .filter(record => !edition || hasConfirmedAdoption(record))
        .sort(compareRecords);
      ready = true;
      applyFilters();
      reverseSearch?.load(allRecords);
    } catch (error) {
      console.error(error);
      reverseSearch?.showError();
      showError('データの読み込みに失敗しました: ' + (error && error.message ? error.message : '不明なエラー'));
    }
  }

  async function loadJson(path) {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(path + ' の読み込みに失敗しました（' + response.status + '）');
    }
    return response.json();
  }

  async function loadReadings() {
    if (!readingsPath) return {};
    try {
      const index = await loadJson(readingsPath);
      return isPlainObject(index) ? index : {};
    } catch (error) {
      console.warn('かな検索用データを読み込めませんでした', error);
      return {};
    }
  }

  function normalizeDB(data, adoptions) {
    let records = [];

    if (Array.isArray(data)) {
      records = data.map(function (item, index) {
        return normalizeRecord(item, index, '', adoptions);
      });
    } else if (isPlainObject(data)) {
      records = Object.keys(data).map(function (key, index) {
        const item = data[key];
        if (isPlainObject(item)) {
          return normalizeRecord(item, index, key, adoptions);
        }
        return normalizeRecord({}, index, key, adoptions);
      });
    }

    return records;
  }

  function normalizeRecord(item, index, sourceKey, adoptions) {
    const id = normalizeText(item.id) || normalizeText(sourceKey) || ('row_' + (index + 1));
    const adoption = Object.hasOwn(adoptions, id) ? adoptions[id] : {};
    const elementaryAdoption = resolveAdoption(adoption.elementary, adoption.source);
    const juniorAdoption = resolveAdoption(adoption.junior, adoption.source);
    const prefecture = normalizeText(item.prefecture);
    const location = normalizeText(adoption.location || item.location);
    const schoolName = normalizeText(adoption.schoolName || item.schoolName);
    const schoolType = normalizeSchoolType(item.schoolType);
    const ownerPrefix = schoolName.match(SCHOOL_OWNER_PREFIX);
    const establishment = ownerPrefix?.[1] || getEstablishment(schoolType, schoolName, prefecture, location);
    const aliases = Array.isArray(adoption.aliases) ? adoption.aliases : [];

    const elementaryRaw = elementaryAdoption?.subjects || (isPlainObject(item.elementary) ? item.elementary : {});
    const juniorRaw = juniorAdoption?.subjects || (isPlainObject(item.junior) ? item.junior : {});

    const displayName = (ownerPrefix ? schoolName.slice(ownerPrefix[0].length) : schoolName) ||
      location || '名称未設定';

    return {
      id: id,
      elementaryAdoption: elementaryAdoption,
      juniorAdoption: juniorAdoption,
      aliases: aliases,
      locationSearchTerms: buildLocationSearchTerms(prefecture, schoolName ? [location] : [location, ...aliases]),
      schoolSearchReadings: lookupSchoolReadings(prefecture, schoolName, aliases),
      prefectureCode: toNumber(item.prefectureCode, 9999),
      prefecture: prefecture,
      adoptionAreaCode: toNumber(item.adoptionAreaCode, 9999),
      location: location,
      schoolName: schoolName,
      displayOrder: toNumber(item.displayOrder, 9999),
      schoolType: schoolType,
      establishment: establishment,
      elementaryRaw: elementaryRaw,
      juniorRaw: juniorRaw,
      elementary: normalizeSubjects(elementaryRaw),
      junior: normalizeSubjects(juniorRaw),
      displayName: displayName
    };
  }

  function getEstablishment(schoolType, schoolName, prefecture, location) {
    if (schoolType === '国私立' && PRIVATE_SCHOOL_NAMES.has(schoolName.normalize('NFKC'))) return '私立';
    if (schoolType !== '公立' || schoolName) return schoolType;

    const district = readingKey(location);
    if (/市(?:.+区)?$/u.test(district)) return '市立';
    if (prefecture === '東京都' && district.endsWith('区')) return '区立';
    return '公立';
  }

  function resolveAdoption(subjects, sourceId) {
    if (!isPlainObject(subjects) || !Object.keys(subjects).length || !Object.hasOwn(sources, sourceId)) {
      return null;
    }
    const source = sources[sourceId];
    if (!source?.label || !/^https:\/\//i.test(source.url)) return null;
    return { subjects: subjects };
  }

  function compareRecords(a, b) {
    if (a.prefectureCode !== b.prefectureCode) {
      return a.prefectureCode - b.prefectureCode;
    }
    if (a.adoptionAreaCode !== b.adoptionAreaCode) {
      return a.adoptionAreaCode - b.adoptionAreaCode;
    }

    const aLoc = a.location || '';
    const bLoc = b.location || '';
    if (aLoc !== bLoc) {
      return aLoc.localeCompare(bLoc, 'ja');
    }

    if (a.displayOrder !== b.displayOrder) {
      return a.displayOrder - b.displayOrder;
    }

    const aSchool = a.schoolName || '';
    const bSchool = b.schoolName || '';
    return aSchool.localeCompare(bSchool, 'ja');
  }

  function normalizeSubjects(subjects) {
    if (!isPlainObject(subjects)) return {};

    const result = {};

    Object.keys(subjects).forEach(function (subjectName) {
      if (isHiddenSupplementSubjectKey(subjectName)) return;

      const normalizedName = normalizeSubjectName(subjectName);
      if (!normalizedName) return;

      const normalizedValue = normalizeSubjectValue(subjects[subjectName]);

      if (!result[normalizedName]) {
        result[normalizedName] = normalizedValue;
      } else {
        result[normalizedName] = mergeSubjectValue(result[normalizedName], normalizedValue);
      }
    });

    return result;
  }

  function normalizeSubjectValue(value) {
    if (value == null) {
      return {
        publisher: '',
        note: '',
        hasChu3: false
      };
    }

    if (typeof value === 'string' || typeof value === 'number') {
      return splitPublisherAndNote(String(value));
    }

    if (isPlainObject(value)) {
      const publisher = normalizeText(
        value.publisher ||
        value.pub ||
        value.text ||
        value.name ||
        value.label ||
        value.value ||
        ''
      );

      const note = normalizeText(
        value.note ||
        value.memo ||
        value.remark ||
        value.備考 ||
        value.注記 ||
        value.chu3Note ||
        ''
      );

      return {
        publisher: publisher,
        note: note,
        hasChu3: Boolean(note)
      };
    }

    return {
      publisher: normalizeText(value),
      note: '',
      hasChu3: false
    };
  }

  function splitPublisherAndNote(text) {
    const trimmed = normalizeText(text);

    if (!trimmed) {
      return {
        publisher: '',
        note: '',
        hasChu3: false
      };
    }

    const noteMatch = trimmed.match(/^(.*?)(※.+)$/);
    if (noteMatch) {
      return {
        publisher: normalizeText(noteMatch[1]),
        note: normalizeText(noteMatch[2]),
        hasChu3: true
      };
    }

    const chu3Match = trimmed.match(/^(.*?)([（(].*(中3|中３|3年|３年).*[)）])$/);
    if (chu3Match) {
      return {
        publisher: normalizeText(chu3Match[1]),
        note: normalizeText(chu3Match[2]),
        hasChu3: true
      };
    }

    return {
      publisher: trimmed,
      note: '',
      hasChu3: false
    };
  }

  function applyFilters() {
    if (!ready) return;

    if (!hasActiveSearchCondition()) {
      filteredRecords = [];
      updateResultInfo(true);
      renderResults(true);
      return;
    }

    filteredRecords = allRecords.filter(function (record) {
      return matchPrefecture(record) && matchSchoolType(record) && matchKeyword(record);
    }).sort((a, b) => ESTABLISHMENT_BADGES[a.establishment].order - ESTABLISHMENT_BADGES[b.establishment].order);

    updateResultInfo(false);
    renderResults(false);
  }

  function hasActiveSearchCondition() {
    return Boolean(
      state.keyword ||
      state.prefecture ||
      (state.schoolType && state.schoolType !== 'all')
    );
  }

  function hasConfirmedAdoption(record) {
    return Boolean(record.elementaryAdoption || record.juniorAdoption);
  }

  function matchPrefecture(record) {
    if (!state.prefecture) return true;
    return record.prefecture === state.prefecture;
  }

  function matchSchoolType(record) {
    const filter = state.schoolType;
    return filter === 'all' || filter === record.schoolType ||
      filter === ESTABLISHMENT_BADGES[record.establishment].group;
  }

  function matchKeyword(record) {
    const keyword = state.normalizedKeyword;
    if (!keyword) return true;

    const locationKeyword = readingKey(keyword);
    if (locationKeyword && record.locationSearchTerms.some(term => term.startsWith(locationKeyword))) return true;
    if (record.schoolSearchReadings.some(reading => reading.includes(keyword))) return true;
    return normalizeSearch(buildSearchText(record)).includes(keyword);
  }

  function buildLocationSearchTerms(prefecture, names) {
    const prefectureReading = readings.prefectures?.[prefecture] || '';
    const locations = readings.locations?.[prefecture] || {};
    const terms = [prefecture, prefectureReading];

    for (const name of names) {
      const location = readingKey(name);
      if (!location) continue;

      const reading = locations[location] || '';
      terms.push(location, prefecture + location);
      if (reading) terms.push(reading, prefectureReading + reading);

      // 郡名や政令指定都市名を省いた町村名・区名でも検索できるようにする。
      const county = location.match(/^(.+郡)(.+[町村])$/u);
      const subdivision = county || location.match(/^(.+市)(.+区)$/u);
      if (!subdivision) continue;

      const [, parent, municipality] = subdivision;
      const parentReading = locations[parent];
      const shortReading = parentReading && reading.startsWith(parentReading)
        ? reading.slice(parentReading.length)
        : locations[municipality] || (county ? reading.match(/^.+?ぐん(.+)$/u)?.[1] : '');
      terms.push(municipality, shortReading);
    }

    return [...new Set(terms.filter(Boolean).map(term => normalizeSearch(term.toLowerCase())))];
  }

  function lookupSchoolReadings(prefecture, schoolName, aliases) {
    if (!schoolName) return [];
    const schools = readings.schools?.[prefecture];
    return [schoolName, ...aliases]
      .map(name => schools?.[schoolReadingKey(name)])
      .filter(Boolean)
      .map(normalizeSearch);
  }

  function readingKey(value) {
    return normalizeText(value).normalize('NFKC').replace(/[【】\s]/gu, '');
  }

  function schoolReadingKey(value) {
    const name = normalizeText(value).normalize('NFKC');
    return readingKey(name.replace(SCHOOL_OWNER_PREFIX, ''));
  }

  function buildSearchText(record) {
    const elementary = canShowSection(record.elementaryAdoption) ? record.elementary : {};
    const junior = canShowSection(record.juniorAdoption) ? record.junior : {};
    const elementaryText = Object.keys(elementary).map(function (subject) {
      const val = elementary[subject];
      return [subject, val.publisher, val.note].join(' ');
    }).join(' ');

    const juniorText = Object.keys(junior).map(function (subject) {
      const val = junior[subject];
      return [subject, val.publisher, val.note].join(' ');
    }).join(' ');

    const chu3English = canShowSection(record.juniorAdoption) ? getChu3EnglishPublisher(record) : '';

    return [
      record.schoolName,
      record.schoolType,
      record.establishment,
      ...(record.schoolName ? record.aliases : []),
      elementaryText,
      juniorText,
      chu3English
    ].join(' ').toLowerCase();
  }

  function normalizeSearch(value) {
    return value.normalize('NFKC').replace(/\s+/gu, '')
      .replace(/[ァ-ヶヽヾ]/gu, kana => String.fromCharCode(kana.charCodeAt(0) - 0x60));
  }

  function canShowSection(confirmedAdoption) {
    return !adoptionsPath || Boolean(confirmedAdoption);
  }

  function renderResults(isInitialState) {
    const resultsEl = document.getElementById('results');
    if (!resultsEl) return;

    if (isInitialState) {
      resultsEl.innerHTML = `
        <div class="no-results">
          <span>🔎</span>
          市区町村名・学校名で検索、または都道府県・種別を指定すると表示されます
        </div>
      `;
      return;
    }

    if (!filteredRecords.length) {
      resultsEl.innerHTML = `
        <div class="no-results">
          <span>🔍</span>
          該当するデータがありません
        </div>
      `;
      return;
    }

    resultsEl.innerHTML = filteredRecords.map(renderCard).join('');
  }

  function renderCard(record) {
    const badge = ESTABLISHMENT_BADGES[record.establishment];
    const prefectureRegion = adoptionsPath && PREFECTURE_REGIONS.get(record.prefecture);
    const prefectureClass = prefectureRegion ? ' pref-tag-' + prefectureRegion : '';
    const titleClass = record.schoolType === '公立' && record.establishment !== '公立' ? ' card-title-' + badge.group : '';
    const chu3English = getChu3EnglishPublisher(record);
    const locationNote = buildLocationNote(record);

    return `
      <div class="card${adoptionsPath ? ' card-' + badge.group : ''}">
        <div class="card-header">
          <div class="card-title${titleClass}">${escapeHtml(record.displayName)}</div>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; justify-content:flex-end;">
            <span class="tag tag-${badge.group}">${escapeHtml(record.establishment)}</span>
            ${record.prefecture ? `<span class="pref-tag${prefectureClass}">${escapeHtml(record.prefecture)}</span>` : ''}
          </div>
        </div>
        <div class="card-body">
          ${renderSchoolSection('🏫 小学校', 'elem', record.elementary, false, '', record.elementaryAdoption)}
          ${renderSchoolSection('📖 中学校', 'jhs', record.junior, true, chu3English, record.juniorAdoption)}
          ${locationNote ? `<p class="location-note">📍 ${escapeHtml(locationNote)}</p>` : ''}
        </div>
        ${cardPreviewEnabled ? `<button type="button" class="card-preview-trigger" aria-haspopup="dialog" aria-controls="cardPreview" aria-label="${escapeHtml(record.displayName)}を拡大表示"></button>` : ''}
      </div>
    `;
  }

  function renderSchoolSection(label, className, subjects, isJhs, chu3English, adoption) {
    if (adoptionsPath && (!Object.keys(subjects).length || !canShowSection(adoption))) return '';

    const entries = Object.keys(subjects).map(function (key) {
      return [key, subjects[key]];
    });

    const sortedEntries = sortSubjectEntries(entries, isJhs);

    const bodyHtml = sortedEntries.length
      ? sortedEntries.map(function (entry) {
          return renderSubject(entry[0], entry[1], isJhs, chu3English);
        }).join('')
      : `
        <div class="subject">
          <span class="subject-name">-</span>
          <span class="subject-pub">データなし</span>
        </div>
      `;

    const footnote = (isJhs && chu3English)
      ? `<p style="font-size:0.68rem;color:#e74c3c;margin-top:4px;">※英語：青=中1・2、赤=中3（旧採択）</p>`
      : '';

    return `
      <div class="school-section">
        <span class="section-label ${className}">${escapeHtml(label)}</span>
        <div class="subjects ${isJhs ? 'jhs' : ''}">
          ${bodyHtml}
        </div>
        ${footnote}
      </div>
    `;
  }

  function renderSubject(subjectName, value, isJhs, chu3English) {
    const data = normalizeSubjectValue(value);
    const normalizedName = normalizeSubjectName(subjectName);
    const displaySubjectName = formatSubjectLabel(normalizedName);

    if (isJhs && normalizedName === '英語' && chu3English) {
      return `
        <div class="subject">
          <span class="subject-name">${escapeHtml(displaySubjectName)}</span>
          <span class="subject-pub has-chu3">${escapeHtml(data.publisher || '—')}</span>
          <span class="chu3-note">中3:${escapeHtml(chu3English)}</span>
        </div>
      `;
    }

    return `
      <div class="subject">
        <span class="subject-name">${escapeHtml(displaySubjectName)}</span>
        <span class="subject-pub ${data.hasChu3 ? 'has-chu3' : ''}">
          ${escapeHtml(data.publisher || '—')}
        </span>
        ${data.note ? `<span class="chu3-note">${escapeHtml(data.note)}</span>` : ''}
      </div>
    `;
  }

  function sortSubjectEntries(entries, isJhs) {
    const order = isJhs ? JHS_ORDER : ELEM_ORDER;

    return entries.slice().sort(function (a, b) {
      const aName = normalizeSubjectName(a[0]);
      const bName = normalizeSubjectName(b[0]);

      const aIndex = order.indexOf(aName);
      const bIndex = order.indexOf(bName);

      if (aIndex === -1 && bIndex === -1) {
        return String(aName).localeCompare(String(bName), 'ja');
      }
      if (aIndex === -1) return 1;
      if (bIndex === -1) return -1;
      return aIndex - bIndex;
    });
  }

  function getChu3EnglishPublisher(record) {
    const direct = firstNonEmpty(
      record.chu3English,
      record.englishChu3,
      record.juniorChu3English,
      record.middleEnglishChu3
    );
    if (direct) return direct;

    const rawJunior = isPlainObject(record.juniorRaw) ? record.juniorRaw : {};

    const specialKeys = [
      '英語中3',
      '中3英語',
      '英語_中3',
      '英語-中3',
      '英語（中3）',
      '英語(中3)',
      '英語旧採択',
      '英語_旧採択',
      '英語-旧採択',
      '旧採択英語'
    ];

    for (const key of specialKeys) {
      const val = normalizeText(rawJunior[key]);
      if (val) return val;
    }

    const rawEnglishValue = findEnglishSubjectRaw(rawJunior);
    const fromRawEnglish = extractChu3FromValue(rawEnglishValue);
    if (fromRawEnglish) return fromRawEnglish;

    const normalizedEnglish = record.junior && record.junior['英語'] ? record.junior['英語'] : null;
    const fromNormalized = extractChu3FromValue(normalizedEnglish);
    if (fromNormalized) return fromNormalized;

    return '';
  }

  function findEnglishSubjectRaw(subjects) {
    if (!isPlainObject(subjects)) return null;

    const keys = Object.keys(subjects);
    for (const key of keys) {
      if (normalizeSubjectName(key) === '英語') {
        return subjects[key];
      }
    }

    return null;
  }

  function extractChu3FromValue(value) {
    if (value == null) return '';

    if (typeof value === 'string' || typeof value === 'number') {
      return extractChu3FromText(String(value));
    }

    if (isPlainObject(value)) {
      const direct = firstNonEmpty(
        value.chu3Publisher,
        value.middle3Publisher,
        value.oldPublisher,
        value.中3,
        value.中３,
        value['中3出版社'],
        value['中３出版社']
      );
      if (direct) return direct;

      return firstNonEmpty(
        extractChu3FromText(value.note),
        extractChu3FromText(value.memo),
        extractChu3FromText(value.remark),
        extractChu3FromText(value.備考),
        extractChu3FromText(value.注記),
        extractChu3FromText(value.text),
        extractChu3FromText(value.publisher),
        extractChu3FromText(value.value)
      );
    }

    return '';
  }

  function extractChu3FromText(text) {
    const t = normalizeText(text);
    if (!t) return '';

    const match = t.match(/中[3３]\s*[:：]\s*([^\n\r※（）()]+)/);
    if (match) return normalizeText(match[1]);

    const matchParen = t.match(/[（(]\s*中[3３]\s*[:：]\s*([^)）]+)[)）]/);
    if (matchParen) return normalizeText(matchParen[1]);

    return '';
  }

  function buildLocationNote(record) {
    const parts = [];

    if (record.prefecture) parts.push(record.prefecture);
    if (record.location) parts.push(record.location);

    return parts.join(' / ');
  }

  function updateResultInfo(isInitialState) {
    if (adoptionsPath) {
      const count = (isInitialState ? allRecords : filteredRecords).length.toLocaleString('ja-JP');
      setResultInfo(isInitialState ? '全' + count + '件' : count + '件を表示');
      return;
    }
    if (!allRecords.length) {
      setResultInfo('データがありません');
      return;
    }

    if (isInitialState) {
      setResultInfo(
        '全' + allRecords.length.toLocaleString() + '件のデータを読み込み済み / 0件表示'
      );
      return;
    }

    setResultInfo(
      '全' + allRecords.length.toLocaleString() + '件中 ' +
      filteredRecords.length.toLocaleString() + '件を表示'
    );
  }

  function setResultInfo(text) {
    const el = document.getElementById('resultInfo');
    if (el) el.textContent = text;
  }

  function showError(message) {
    setResultInfo(message);

    const resultsEl = document.getElementById('results');
    if (resultsEl) {
      resultsEl.innerHTML = `
        <div class="no-results">
          <span>⚠️</span>
          ${escapeHtml(message)}
        </div>
      `;
    }
  }

  function normalizeSchoolType(value) {
    const text = normalizeText(value);

    if (!text) return '公立';

    if (
      text.includes('国私') ||
      text.includes('私立') ||
      text.includes('国立') ||
      text.includes('私学')
    ) {
      return '国私立';
    }

    return '公立';
  }

  function normalizeSubjectName(subjectName) {
    const name = normalizeText(subjectName);

    if (!name) return '';

    if (
      name === '英語' ||
      name === '外国語' ||
      name === '外国語科' ||
      name === '外国語活動' ||
      name === '英'
    ) {
      return '英語';
    }

    if (name === '算') return '算数';
    if (name === '数') return '数学';
    if (name === '国') return '国語';
    if (name === '理') return '理科';
    if (name === '社') return '社会';
    if (name === '地') return '地理';
    if (name === '歴') return '歴史';
    if (name === '公') return '公民';
    if (name === '保健') return '保健体育';

    return name;
  }

  function formatSubjectLabel(subjectName) {
    const name = normalizeSubjectName(subjectName);
    if (name === '保健体育') return '保体';
    return name;
  }

  function isHiddenSupplementSubjectKey(subjectName) {
    const name = normalizeText(subjectName);

    return [
      '英語中3',
      '中3英語',
      '英語_中3',
      '英語-中3',
      '英語（中3）',
      '英語(中3)',
      '英語旧採択',
      '英語_旧採択',
      '英語-旧採択',
      '旧採択英語'
    ].includes(name);
  }

  function mergeSubjectValue(baseValue, newValue) {
    return {
      publisher: baseValue.publisher || newValue.publisher || '',
      note: baseValue.note || newValue.note || '',
      hasChu3: Boolean(baseValue.hasChu3 || newValue.hasChu3)
    };
  }

  function firstNonEmpty() {
    for (let i = 0; i < arguments.length; i++) {
      const text = normalizeText(arguments[i]);
      if (text) return text;
    }
    return '';
  }

  function toNumber(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function normalizeText(value) {
    if (value == null) return '';
    return String(value).trim();
  }

  function isPlainObject(value) {
    return Object.prototype.toString.call(value) === '[object Object]';
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
})();
