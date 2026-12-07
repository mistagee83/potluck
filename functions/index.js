// Potluck Cloud Functions (codebase `potluck`, Node 22, 2nd gen, europe-west1). All callables, named pl*
// (function names are global in the shared mrashub project). Engines are copied in by sync-engines.
export {
  plCreateProject, plUpdateProject, plLaunch, plAddGroup, plRenameGroup, plSetGroupBrief, plAssignStudent, plRemoveStudent,
  plDecideJoin, plFeedback, plStartAssessment, plTeacherScore, plCloseProject, plCreateInvite, plInviteInfo,
  plAcceptInvite, plRemoveCoTeacher, plExhibition, plSummary, plAssessProgress,
} from './teacher.js';
export {
  plJoin, plJoinStatus, plLeaveDevice, plChooseGroup, plTask, plSubmit, plAssess, plGallery, plExhibitionView,
} from './student.js';
export {
  plIdeaSpark, plCreateFromIdea, plTailorInputs, plTailorStep, plTailorDecide, plEditCriteria, plFeedbackDraft, plFeedbackApprove,
} from './ai.js';
export {
  plAdminTemplates, plAdminImportBuiltins, plAdminUpload, plAdminSetTemplate, plSaveAsTemplate, plDeleteTemplate,
} from './templates.js';
// Team draw (stand-alone, SPEC 9b): teacher, students without accounts, putting a draw into a project.
export {
  plDrawCreate, plDrawList, plDrawGet, plDrawAction, plDrawAttach, plDrawJoin, plDrawStatus,
} from './draw.js';
// The one scheduled function: closes projects left idle for 180 days (Hub security audit K-7).
export { plCleanup } from './cleanup.js';
