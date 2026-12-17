/**
 * Quiz Service — Simple MCQ quiz system.
 * Teachers create questions with 4 options and 1 correct answer.
 * Students attempt, auto-graded instantly.
 */

import { supabase } from '../../../lib/supabase'

// ─── Teacher Operations ──────────────────────────────────────

export async function createQuiz(courseId, title, passingScore, createdBy, sectionId = null) {
  const { data, error } = await supabase
    .from('quizzes')
    .insert({
      course_id: courseId,
      title,
      passing_score: passingScore,
      section_id: sectionId,
      is_published: false,
      created_by: createdBy,
    })
    .select('id')
    .single()

  if (error) throw error
  return data
}

export async function updateQuiz(quizId, updates) {
  const { error } = await supabase
    .from('quizzes')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', quizId)
  if (error) throw error
}

export async function deleteQuiz(quizId) {
  const { error } = await supabase.from('quizzes').delete().eq('id', quizId)
  if (error) throw error
}

export async function publishQuiz(quizId) {
  return updateQuiz(quizId, { is_published: true })
}

export async function addQuestion(quizId, questionText, options, correctIndex, points = 1) {
  // Get next position
  const { count } = await supabase
    .from('quiz_questions')
    .select('id', { count: 'exact', head: true })
    .eq('quiz_id', quizId)

  const { data: question, error: qErr } = await supabase
    .from('quiz_questions')
    .insert({
      quiz_id: quizId,
      question_type: 'multiple_choice',
      question_text: questionText,
      points,
      position: (count || 0),
    })
    .select('id')
    .single()

  if (qErr) throw qErr

  // Insert options
  const optionRows = options.map((text, i) => ({
    question_id: question.id,
    option_text: text,
    is_correct: i === correctIndex,
    position: i,
  }))

  const { error: oErr } = await supabase.from('quiz_options').insert(optionRows)
  if (oErr) throw oErr

  return question
}

export async function deleteQuestion(questionId) {
  const { error } = await supabase.from('quiz_questions').delete().eq('id', questionId)
  if (error) throw error
}

/**
 * Load a quiz with its questions and options.
 * Students cannot read quiz_options.is_correct (column-level grant), so the
 * answer key is only fetched for staff through get_quiz_answer_key.
 */
export async function getQuizWithQuestions(quizId, { includeAnswers = false } = {}) {
  const { data: quiz } = await supabase
    .from('quizzes')
    .select('*')
    .eq('id', quizId)
    .single()

  if (!quiz) return null

  const { data: questions } = await supabase
    .from('quiz_questions')
    .select('id, question_text, points, position')
    .eq('quiz_id', quizId)
    .order('position')

  const questionIds = (questions || []).map(q => q.id)

  let options = []
  if (questionIds.length > 0) {
    const { data, error } = await supabase
      .from('quiz_options')
      .select('id, question_id, option_text, position')
      .in('question_id', questionIds)
      .order('position')
    if (error) throw error
    options = data || []
  }

  if (includeAnswers && options.length > 0) {
    const { data: key, error } = await supabase.rpc('get_quiz_answer_key', { p_quiz_id: quizId })
    if (error) throw error
    const correct = new Set((key || []).filter(k => k.is_correct).map(k => k.option_id))
    options = options.map(o => ({ ...o, is_correct: correct.has(o.id) }))
  }

  const questionsWithOptions = (questions || []).map(q => ({
    ...q,
    options: options.filter(o => o.question_id === q.id),
  }))

  return { ...quiz, questions: questionsWithOptions }
}

export async function getCourseQuizzes(courseId) {
  const { data } = await supabase
    .from('quizzes')
    .select('id, title, passing_score, is_published, section_id, created_at, course_sections:section_id(title)')
    .eq('course_id', courseId)
    .order('created_at')

  return data || []
}

// ─── Student Operations ──────────────────────────────────────

export async function getQuizForStudent(quizId) {
  // The answer key never leaves the server for students.
  return getQuizWithQuestions(quizId)
}

/**
 * Submit a quiz. Grading, the attempt limit and course progress all happen
 * on the server (submit_quiz_attempt); the browser cannot set its own score.
 * answers: { [questionId]: selectedOptionId }
 */
export async function submitQuizAttempt(quizId, _studentId, answers) {
  const { data, error } = await supabase.rpc('submit_quiz_attempt', {
    p_quiz_id: quizId,
    p_answers: answers || {},
  })
  if (error) throw error

  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('Quiz could not be submitted.')

  return {
    attemptId: row.attempt_id,
    score: Number(row.score),
    totalPoints: Number(row.total_points),
    percentage: Number(row.percentage),
    passed: row.passed === true,
  }
}

export async function getStudentAttempts(quizId, studentId) {
  const { data } = await supabase
    .from('quiz_attempts')
    .select('id, score, percentage, passed, submitted_at')
    .eq('quiz_id', quizId)
    .eq('student_id', studentId)
    .order('submitted_at', { ascending: false })

  return data || []
}

export async function getAttemptDetails(attemptId) {
  const { data: attempt } = await supabase
    .from('quiz_attempts')
    .select('*')
    .eq('id', attemptId)
    .single()

  if (!attempt) return null

  const { data: answers } = await supabase
    .from('quiz_answers')
    .select(`
      id, question_id, selected_option_id, is_correct, points_earned,
      quiz_questions:question_id (question_text, points),
      quiz_options:selected_option_id (option_text)
    `)
    .eq('attempt_id', attemptId)

  return { ...attempt, answers: answers || [] }
}
