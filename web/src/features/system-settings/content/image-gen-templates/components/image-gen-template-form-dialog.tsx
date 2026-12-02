/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { ImageOff } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

import {
  useCreateImageGenTemplate,
  useUpdateImageGenTemplate,
} from '../hooks/use-image-gen-template-mutations'
import {
  jsonToTagsText,
  jsonToUrlsText,
  tagsToJson,
  urlsToJson,
} from '../lib/form-values'
import {
  isSafeImageHref,
  MAX_PREVIEW_URLS,
  MAX_TEMPLATE_DIMENSION,
  parseDimension,
  previewUrlsProblem,
  splitUrlLines,
} from '../lib/validation'
import type { ImageGenTemplate } from '../types'

type TemplateFormValues = {
  title: string
  description: string
  prompt: string
  image_url: string
  thumb_url: string
  width_text: string
  height_text: string
  model: string
  image_urls_text: string
  tags_text: string
  sort: number
  visible: boolean
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  template?: ImageGenTemplate | null
}

const DEFAULT_VALUES: TemplateFormValues = {
  title: '',
  description: '',
  prompt: '',
  image_url: '',
  thumb_url: '',
  width_text: '',
  height_text: '',
  model: '',
  image_urls_text: '',
  tags_text: '',
  sort: 0,
  visible: true,
}

function templateToFormValues(template: ImageGenTemplate): TemplateFormValues {
  return {
    title: template.title,
    description: template.description,
    prompt: template.prompt,
    image_url: template.image_url,
    thumb_url: template.thumb_url ?? '',
    width_text: template.width ? String(template.width) : '',
    height_text: template.height ? String(template.height) : '',
    model: template.model ?? '',
    image_urls_text: jsonToUrlsText(template.image_urls),
    tags_text: jsonToTagsText(template.tags),
    sort: template.sort,
    visible: template.visible,
  }
}

/** Never renders an address that fails `isSafeImageHref`, so a bad value cannot trigger a request. */
function PreviewThumb(props: { url: string }) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  const url = props.url.trim()
  // url 变化时重置失败状态
  useEffect(() => {
    setFailed(false)
  }, [url])
  if (!url) return null
  if (failed || !isSafeImageHref(url)) {
    return (
      <div
        className='bg-muted text-muted-foreground flex h-16 w-16 items-center justify-center rounded-md'
        title={t('Image unavailable')}
      >
        <ImageOff className='h-5 w-5' aria-hidden='true' />
        <span className='sr-only'>{t('Image unavailable')}</span>
      </div>
    )
  }
  return (
    <img
      src={url}
      alt=''
      loading='lazy'
      referrerPolicy='no-referrer'
      className='bg-muted h-16 w-16 rounded-md object-cover'
      onError={() => setFailed(true)}
    />
  )
}

export function ImageGenTemplateFormDialog(props: Props) {
  const { t } = useTranslation()
  const formId = useId()
  const isEditing = !!props.template
  const create = useCreateImageGenTemplate()
  const update = useUpdateImageGenTemplate()

  const form = useForm<TemplateFormValues>({ defaultValues: DEFAULT_VALUES })

  useEffect(() => {
    if (!props.open) return
    form.reset(
      props.template ? templateToFormValues(props.template) : DEFAULT_VALUES
    )
  }, [form, props.open, props.template])

  const urlMessage = t('Enter a same-site path or an https address')
  const dimensionMessage = t('Enter a whole number from 1 to {{max}}', {
    max: MAX_TEMPLATE_DIMENSION,
  })

  const onSubmit = async (values: TemplateFormValues) => {
    const payload = {
      title: values.title.trim(),
      description: values.description,
      prompt: values.prompt,
      image_url: values.image_url.trim(),
      thumb_url: values.thumb_url.trim(),
      width: parseDimension(values.width_text) ?? null,
      height: parseDimension(values.height_text) ?? null,
      model: values.model.trim(),
      image_urls: urlsToJson(values.image_urls_text),
      tags: tagsToJson(values.tags_text),
      sort: Number(values.sort),
      visible: values.visible,
    }

    const res =
      isEditing && props.template
        ? await update.mutateAsync({ id: props.template.id, data: payload })
        : await create.mutateAsync(payload)
    if (res.success) props.onOpenChange(false)
  }

  const isPending = create.isPending || update.isPending

  const [coverUrl, thumbUrl, previewUrlsText] = useWatch({
    control: form.control,
    name: ['image_url', 'thumb_url', 'image_urls_text'],
  })
  const previewUrls = splitUrlLines(previewUrlsText).slice(0, MAX_PREVIEW_URLS)

  let submitLabel = t('Create Template')
  if (isPending) submitLabel = t('Saving...')
  else if (isEditing) submitLabel = t('Update Template')

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={
        isEditing ? t('Edit Image Gen Template') : t('Add Image Gen Template')
      }
      footer={
        <>
          <Button
            type='button'
            variant='outline'
            onClick={() => props.onOpenChange(false)}
            disabled={isPending}
          >
            {t('Cancel')}
          </Button>
          <Button type='submit' form={formId} disabled={isPending}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id={formId}
          onSubmit={form.handleSubmit(onSubmit)}
          className='space-y-4'
        >
          <div className='flex items-center justify-between rounded-lg border p-3'>
            <FormField
              control={form.control}
              name='visible'
              render={({ field }) => (
                <FormItem className='flex flex-row items-center gap-3 space-y-0'>
                  <FormLabel>{t('Visible')}</FormLabel>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='sort'
              render={({ field }) => (
                <FormItem className='flex flex-row items-center gap-2 space-y-0'>
                  <FormLabel className='text-muted-foreground text-sm'>
                    {t('Sort')}
                  </FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      className='w-20'
                      {...field}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name='title'
            rules={{
              validate: (value) =>
                value.trim() !== '' || t('Title is required'),
            }}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Title')}</FormLabel>
                <FormControl>
                  <Input placeholder={t('Template title')} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name='description'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Description')}</FormLabel>
                <FormControl>
                  <Input placeholder={t('Short description')} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name='prompt'
            rules={{
              validate: (value) =>
                value.trim() !== '' || t('Prompt is required'),
            }}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Prompt')}</FormLabel>
                <FormControl>
                  <Textarea
                    className='min-h-[120px]'
                    placeholder={t('Image generation prompt')}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name='image_url'
            rules={{
              validate: (value) => isSafeImageHref(value.trim()) || urlMessage,
            }}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Cover Image URL')}</FormLabel>
                <FormControl>
                  <Input placeholder='/image-samples/example.webp' {...field} />
                </FormControl>
                {coverUrl.trim() && (
                  <div className='pt-1'>
                    <PreviewThumb url={coverUrl} />
                  </div>
                )}
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name='thumb_url'
            rules={{
              validate: (value) =>
                value.trim() === '' ||
                isSafeImageHref(value.trim()) ||
                urlMessage,
            }}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Thumbnail URL')}</FormLabel>
                <FormControl>
                  <Input
                    placeholder='/image-samples/example-thumb.webp'
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t('Optional. A small image used by grids.')}
                </FormDescription>
                {thumbUrl.trim() && (
                  <div className='pt-1'>
                    <PreviewThumb url={thumbUrl} />
                  </div>
                )}
                <FormMessage />
              </FormItem>
            )}
          />

          <div className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
            <FormField
              control={form.control}
              name='width_text'
              rules={{
                validate: (value) =>
                  parseDimension(value) !== undefined || dimensionMessage,
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Width (px)')}</FormLabel>
                  <FormControl>
                    <Input inputMode='numeric' {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='height_text'
              rules={{
                validate: (value) =>
                  parseDimension(value) !== undefined || dimensionMessage,
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Height (px)')}</FormLabel>
                  <FormControl>
                    <Input inputMode='numeric' {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='model'
              rules={{
                maxLength: {
                  value: 128,
                  message: t('Use at most {{count}} characters', {
                    count: 128,
                  }),
                },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Model')}</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <p className='text-muted-foreground -mt-2 text-xs'>
            {t(
              'Width, height and model are shown with the template only. They do not affect how requests are routed.'
            )}
          </p>

          <FormField
            control={form.control}
            name='image_urls_text'
            rules={{
              validate: (value) => {
                const problem = previewUrlsProblem(value)
                if (problem === 'count') {
                  return t('Use at most {{count}} preview images', {
                    count: MAX_PREVIEW_URLS,
                  })
                }
                return problem === null || urlMessage
              },
            }}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Preview Image URLs')}</FormLabel>
                <FormControl>
                  <Textarea
                    className='min-h-[72px] font-mono text-xs'
                    placeholder={
                      'https://example.com/1.jpg\nhttps://example.com/2.jpg'
                    }
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t('One URL per line (up to 4 images)')}
                </FormDescription>
                {previewUrls.length > 0 && (
                  <div className='flex flex-wrap gap-2 pt-1'>
                    {previewUrls.map((url) => (
                      <PreviewThumb key={url} url={url} />
                    ))}
                  </div>
                )}
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name='tags_text'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Tags')}</FormLabel>
                <FormControl>
                  <Input
                    placeholder={t('Portrait, Landscape, Abstract')}
                    {...field}
                  />
                </FormControl>
                <FormDescription>{t('Comma-separated tags')}</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </form>
      </Form>
    </Dialog>
  )
}
