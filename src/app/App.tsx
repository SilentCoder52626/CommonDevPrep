import { lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ContentProvider } from './ContentProvider';
import { ThemeController } from './ThemeController';
import { ToastProvider } from '@/components/common/Toast';
import { AppShell } from '@/components/layout/AppShell';

const DashboardPage = lazy(() => import('@/pages/Dashboard/DashboardPage'));
const PartsPage = lazy(() => import('@/pages/Parts/PartsPage'));
const PartPage = lazy(() => import('@/pages/Parts/PartPage'));
const ReadingPage = lazy(() => import('@/pages/Reading/ReadingPage'));
const PracticeSetupPage = lazy(() => import('@/pages/Practice/PracticeSetupPage'));
const PracticeSessionPage = lazy(() => import('@/pages/Practice/PracticeSessionPage'));
const QuizPage = lazy(() => import('@/pages/Practice/QuizPage'));
const BookmarksPage = lazy(() => import('@/pages/Bookmarks/BookmarksPage'));
const ReviewPage = lazy(() => import('@/pages/Review/ReviewPage'));
const SearchPage = lazy(() => import('@/pages/Search/SearchPage'));
const ProgressPage = lazy(() => import('@/pages/Progress/ProgressPage'));
const SettingsPage = lazy(() => import('@/pages/Settings/SettingsPage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <ContentProvider>
          <ThemeController />
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<DashboardPage />} />
              <Route path="parts" element={<PartsPage />} />
              <Route path="parts/:partId" element={<PartPage />} />
              <Route path="read/:questionId" element={<ReadingPage />} />
              <Route path="practice" element={<PracticeSetupPage />} />
              <Route path="practice/session" element={<PracticeSessionPage />} />
              <Route path="practice/quiz" element={<QuizPage />} />
              <Route path="bookmarks" element={<BookmarksPage />} />
              <Route path="review" element={<ReviewPage />} />
              <Route path="search" element={<SearchPage />} />
              <Route path="progress" element={<ProgressPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </ContentProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
