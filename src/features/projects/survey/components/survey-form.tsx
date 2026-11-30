import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import type { Survey } from '../types'
import CameraOverlay from './form/survey-cameraoverlay'
import ActionBar from './form/survey-formActionBar'
import ProjectSection from './form/survey-formProjectSection'
import LocationSection from './form/survey-formLocationSection'
import FcpSection from './form/survey-formFcpSection'
import EquipmentSection from './form/survey-formEquipmentSection'
import NotesSection from './form/survey-formNotesSection'
import { useCamera } from './form/useCamera'
import { usePhotos } from './form/usePhotos'
import { usePostalCodes } from './form/usePostalCodes'
import { useLocationPicker } from './form/useLocationPicker'
import { useSurveySave } from './form/useSurveySave'
import { getDefaultValues } from './form/utils'

export default function SurveyForm({
  initial,
  onSaved,
  onClose,
  translations,
  language,
}: {
  initial?: Survey | null
  onSaved: (s: Survey) => void
  onClose: () => void
  translations?: any
  language?: string
}) {
  const form = useForm<Survey>({ defaultValues: getDefaultValues(initial) })
  const { handleSubmit, setValue, getValues, watch, register, trigger, getFieldState, setFocus } = form
  const [step, setStep] = useState(0)

  const locationValue = watch('location')

  // merge ค่า location ปัจจุบันกับ patch ที่ส่งเข้ามา
  const updateLocation = (patch: Partial<NonNullable<Survey['location']>>) =>
    setValue('location', { ...(getValues('location') ?? {}), ...patch })

  // ผูกฟิลด์รูปกับฟอร์ม เพื่อให้ค่ารูปเดิม (จากโหมดแก้ไข) ถูกเก็บและแสดงผลได้แน่นอน
  useEffect(() => {
    ;(['signPhoto', 'fcpOverview', 'fcpNameplate', 'fcpInside'] as const).forEach((k) => register(k))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const photos = usePhotos(form)
  const camera = useCamera(form)
  const getLocation = () => getValues('location')
  const postal = usePostalCodes({ initialLocation: initial?.location, getLocation, updateLocation })
  const picker = useLocationPicker({ initialLocation: initial?.location, getLocation, updateLocation, postal })
  const { saving, onSave } = useSurveySave({ filesMap: photos.filesMap, onSaved, onClose, translations })
  const steps = [
    { title: 'ข้อมูลโครงการ', fields: ['surveyDate', 'projectName', 'contact1.name', 'contact1.phone', 'contact1.position'] },
    { title: 'ตำแหน่งโครงการ', fields: [] },
    { title: 'ข้อมูลระบบแจ้งเหตุเพลิงไหม้', fields: [] },
    { title: 'อุปกรณ์', fields: [] },
    { title: 'หมายเหตุ', fields: [] },
  ] as const
  const next = async () => {
    const valid = await trigger(steps[step].fields as any)
    if (valid) setStep((current) => Math.min(current + 1, steps.length - 1))
    else {
      const invalidField = steps[step].fields.find((field) => getFieldState(field as any).invalid)
      if (invalidField) setFocus(invalidField as any)
    }
  }
  const handleInvalidSubmit = () => {
    const requiredFields = steps[0].fields
    const invalidField = requiredFields.find((field) => getFieldState(field as any).invalid)
    setStep(0)
    if (invalidField) window.setTimeout(() => setFocus(invalidField as any), 0)
  }
  return (
    <>
      <form className="survey-form" onSubmit={handleSubmit((v) => onSave(v, true), handleInvalidSubmit)}>
        <ActionBar saving={saving} onSaveDraft={() => { void onSave(getValues(), false) }} translations={translations} />
        <div className="survey-stepper" aria-label="ขั้นตอนแบบสำรวจ">
          <div className="survey-stepper-count">ขั้นตอนที่ {step + 1} จาก {steps.length}</div>
          <div className="survey-stepper-title">{steps[step].title}</div>
          <nav className="survey-stepper-nav" aria-label="เลือกหัวข้อแบบสำรวจ">{steps.map((item, index) => <button type="button" key={item.title} aria-current={step === index ? 'step' : undefined} onClick={() => setStep(index)} className={step === index ? 'is-current' : ''}><span>{index + 1}</span>{item.title}</button>)}</nav>
        </div>

        {step === 0 && <ProjectSection form={form} photos={photos} openCamera={camera.openCamera} translations={translations} />}
        {step === 1 && <LocationSection locationValue={locationValue} updateLocation={updateLocation} picker={picker} postal={postal} translations={translations} />}
        {step === 2 && <FcpSection form={form} photos={photos} openCamera={camera.openCamera} translations={translations} />}
        {step === 3 && <EquipmentSection form={form} photos={photos} openCamera={camera.openCamera} isEditing={!!initial} translations={translations} />}
        {step === 4 && <NotesSection form={form} translations={translations} />}
        <div className="survey-stepper-actions">
          <button type="button" className="dms-back-btn" disabled={step === 0} onClick={() => setStep((current) => Math.max(current - 1, 0))}>ย้อนกลับ</button>
          {step < steps.length - 1
            ? <button type="button" className="dms-create-btn" onClick={() => void next()}>ถัดไป</button>
            : <span className="survey-step-complete">ครบทุกหัวข้อแล้ว · กด “ส่ง” ด้านบนเพื่อส่งแบบสำรวจ</span>}
        </div>
      </form>

      <CameraOverlay
        cameraOpenFor={camera.cameraOpenFor}
        capturedTemp={camera.capturedTemp}
        videoRef={camera.videoRef}
        onCapture={camera.captureFromCamera}
        onConfirm={camera.confirmCaptured}
        onRetake={camera.retake}
        onClose={camera.closeCamera}
      />
    </>
  )
}
