import type { WorkbenchCourseMeta } from '../../core/dynamicCourse';
import type { CourseCorpus } from '../../data/courses/registry';
import type { AppStore } from '../store';

const EMPTY_CORPUS: CourseCorpus = { knowledgePoints: [], flashcards: [], quizzes: [] };

/**
 * Active course (built-in or uploaded dynamic course) for the course workbench views.
 * App.ensureViewForTab() awaits loadCourseCorpus() or ensureDynamicCourseLoaded() before
 * rendering any course view, so the corpus is always ready here.
 */
export function getActiveCourseContext(store: AppStore): {
  meta: WorkbenchCourseMeta;
  corpus: CourseCorpus;
} {
  const courseId = store.getActiveCourseId();
  const meta = store.getCourseMetaById(courseId);
  return { meta, corpus: store.getLoadedCourseCorpusById(courseId) ?? EMPTY_CORPUS };
}
