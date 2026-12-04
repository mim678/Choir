'use client';
import {tr,translated,uiLocale} from '@/lib/i18n.mjs';

import React, {useMemo, useState} from 'react';
import {BookOpen, ChevronDown, Search, X} from 'lucide-react';
import {openSupport} from './support-chat';
import {MessageCircle} from 'lucide-react';
import {useLanguage} from './language';
import {helpSections, matchesHelp} from './help-content';
import './help.css';

const groupHelpSections = helpSections.filter(section => section.id !== 'singing' && section.id !== 'singing-report');

export function HelpPage({collectiveType='choir'}:{collectiveType?:string}) {
  const language=useLanguage();
  const availableSections=collectiveType==='choir'?helpSections:groupHelpSections;
  const total=availableSections.reduce((count,section)=>count+section.articles.length,0);
  const imagePath=(src:string)=>language==='ru'?src:src.replace('/help/','/help/'+language+'/');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const sections = useMemo(() => availableSections
    .filter(section => category === 'all' || section.id === category)
    .map(section => ({...section, articles: section.articles.filter(article => matchesHelp(article, section, query))}))
    .filter(section => section.articles.length), [category, query, language, availableSections, collectiveType]);
  const count = sections.reduce((sum, section) => sum + section.articles.length, 0);
  const anyOpen = sections.some(section => section.articles.some(article => opened.has(article.id)));

  function toggle(id: string, open: boolean) {
    setOpened(previous => {
      if (previous.has(id) === open) return previous;
      const next = new Set(previous);
      if (open) next.add(id); else next.delete(id);
      return next;
    });
  }
  function reset() {setQuery(''); setCategory('all'); setOpened(new Set());}

  return <section className="help-page" aria-labelledby="help-title">
    <div className="page-title"><div><p className="eyebrow">{tr("Справочник дирижёра")}</p><h1 id="help-title">{tr("Инструкции")}</h1><p>{tr("Ответы на вопросы о «Созвучии». Нажмите на вопрос, чтобы открыть пошаговую инструкцию.")}</p></div><BookOpen className="help-title-icon" size={36} aria-hidden="true"/></div>
    {typeof window!=='undefined'&&(window as any).CHOIR_LOCAL&&<section className="help-support"><div><h2>{tr("Нужна помощь?")}</h2><p>{tr("Напишите нам, приложите файл или запишите голосовое. Ответ появится в чате.")}</p></div><button onClick={openSupport}><MessageCircle size={20}/> {tr(" Написать в поддержку")}</button></section>}
    <div className="help-tools panel">
      <label className="help-search"><Search size={20} aria-hidden="true"/><input type="search" aria-label={tr("Поиск по инструкциям")} placeholder={tr("Например, опоздание или название песни")} value={query} onChange={event => setQuery(event.target.value)}/>{query&&<button className="icon-button" aria-label={tr("Очистить поиск инструкций")} onClick={() => setQuery('')}><X size={18}/></button>}</label>
      <p className="help-search-note">{tr("Поиск по вопросам и полному тексту ответов.")}</p>
      <label className="help-category-select"><span>{tr("Тема")}</span><select aria-label={tr("Тема инструкций")} value={category} onChange={event => setCategory(event.target.value)}><option value="all">{tr("Все темы · ")}{total}</option>{availableSections.map(section => <option key={section.id} value={section.id}>{section.title} · {section.articles.length}</option>)}</select></label>
      <div className="help-categories" role="group" aria-label={tr("Темы инструкций")}>
        <button aria-pressed={category === 'all'} onClick={() => setCategory('all')}>{tr("Все темы ")}<span>{total}</span></button>
        {availableSections.map(section => <button key={section.id} aria-pressed={category === section.id} onClick={() => setCategory(section.id)}>{section.title} <span>{section.articles.length}</span></button>)}
      </div>
    </div>
    <div className="help-results-bar"><p role="status" aria-live="polite">{tr("Вопросов: ")}{count} {tr(" из ")}{total}</p>{count>0&&<button className="text-button" onClick={() => setOpened(anyOpen ? new Set() : new Set(sections.flatMap(section => section.articles.map(article => article.id))))}>{anyOpen ? tr("Свернуть ответы") : tr("Развернуть ответы")}</button>}</div>
    {sections.map(section => <section key={section.id} className="help-section" aria-labelledby={'help-section-'+section.id}>
      <div className="help-section-heading"><h2 id={'help-section-'+section.id}>{section.title}</h2><p>{section.description}</p></div>
      <div className="help-questions">{section.articles.map(article => <details className="help-question" key={article.id} open={opened.has(article.id)}>
        <summary id={'help-question-'+article.id} onClick={event => {event.preventDefault(); toggle(article.id, !opened.has(article.id));}}><span>{article.question}</span><ChevronDown size={20} aria-hidden="true"/></summary>
        <div className="help-answer" aria-labelledby={'help-question-'+article.id}>
          <ol>{article.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
          {article.note&&<p className="help-note">{article.note}</p>}
          {article.image&&collectiveType==='choir'&&<figure><img src={imagePath(article.image.src)} alt={article.image.alt} loading="lazy"/><figcaption>{article.image.caption}</figcaption><a className="help-image-link" href={imagePath(article.image.src)} target="_blank" rel="noreferrer">{tr("Открыть скриншот крупнее ")}<span className="help-new-window">{tr("(в новой вкладке)")}</span></a></figure>}
        </div>
      </details>)}</div>
    </section>)}
    {!count&&<div className="panel help-empty"><Search size={28} aria-hidden="true"/><h2>{tr("Подходящих вопросов нет")}</h2><p>{tr("Попробуйте более короткое слово или выберите другую тему.")}</p><button onClick={reset}>{tr("Сбросить поиск и тему")}</button></div>}
    <p className="help-footer">{tr("Справочник описывает кнопки и правила приложения. Скриншоты — учебные примеры; имена и записи вымышлены.")}</p>
  </section>;
}
