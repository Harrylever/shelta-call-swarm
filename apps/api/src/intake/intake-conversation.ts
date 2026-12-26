import {
  StudentConversation,
  type ConversationOptions,
  type StudentModel,
} from '../call/student-conversation';
import {
  applyStudentFacts,
  emptyRequest,
  isComplete,
  readBack,
  type CompleteRequest,
  type StudentFacts,
  type StudentRequest,
} from './request';

export const INTAKE_OPENING =
  'Hi, this is Shelta’s AI assistant. Tell me what room you need, and I will phone landlords for you and call you back. Which area do you want to live in?';

export type IntakeModel = StudentModel<StudentRequest, StudentFacts>;

/** The student's first call: what they need, and their yes to landlords being called. */
export class IntakeConversation extends StudentConversation<
  StudentRequest,
  CompleteRequest,
  StudentFacts
> {
  /** `today` is YYYY-MM-DD. */
  constructor(options: ConversationOptions<IntakeModel, CompleteRequest> & { today: string }) {
    super(
      {
        opening: INTAKE_OPENING,
        initial: emptyRequest(),
        apply: (request, facts, heard) => applyStudentFacts(request, facts, heard, options.today),
        isComplete,
        readBack,
      },
      options,
    );
  }
}
