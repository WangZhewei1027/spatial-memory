import { useRef, useState } from "react";
import { Camera, ImageIcon, Loader2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useTranslation } from "react-i18next";

interface CameraUploadProps {
  progressLabel?: string;
  onUpload: (
    imageData: string,
    title?: string,
    description?: string,
  ) => Promise<void>;
  disabled: boolean;
}

export function CameraUpload({ onUpload, disabled, progressLabel }: CameraUploadProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  // 触发相机
  const triggerCamera = () => {
    fileInputRef.current?.click();
  };

  // 触发相册
  const triggerGallery = () => {
    galleryInputRef.current?.click();
  };

  // 处理文件选择
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const imageData = event.target?.result as string;
      setCapturedImage(imageData);
    };
    reader.readAsDataURL(file);
  };

  // 重新拍照
  const retakePhoto = () => {
    setCapturedImage(null);
    setTitle("");
    setDescription("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    if (galleryInputRef.current) {
      galleryInputRef.current.value = "";
    }
  };

  // 上传照片
  const handleUpload = async () => {
    if (!capturedImage) return;

    setUploading(true);
    try {
      await onUpload(
        capturedImage,
        title || undefined,
        description || undefined,
      );
      setCapturedImage(null);
      setTitle("");
      setDescription("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      if (galleryInputRef.current) {
        galleryInputRef.current.value = "";
      }
    } catch {
      // The page shows the error; keep the photo so the user can retry.
    } finally {
      setUploading(false);
    }
  };

  return (
    <Card className="overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleFileChange}
        disabled={disabled}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
        disabled={disabled}
      />

      {!capturedImage ? (
        <div className="p-8 flex flex-col items-center justify-center min-h-[300px]">
          <Camera className="h-16 w-16 mb-4 text-muted-foreground" />
          <p className="text-muted-foreground mb-6 text-center">
            {t("onsite.cameraPrompt")}
          </p>
          <Button
            size="lg"
            className="w-full max-w-xs mb-4"
            onClick={triggerCamera}
            disabled={disabled}
          >
            <Camera className="h-5 w-5 mr-2" />
            {t("onsite.takePhoto")}
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="w-full max-w-xs"
            onClick={triggerGallery}
            disabled={disabled}
          >
            <ImageIcon className="h-5 w-5 mr-2" />
            {t("onsite.selectFromGallery")}
          </Button>
        </div>
      ) : (
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={capturedImage}
            alt={t("onsite.photoPreview")}
            className="w-full max-h-[70vh] object-contain bg-muted"
          />
          <div className="p-4 space-y-2">
            {/* 标题和描述输入 */}
            <div className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="image-title">{t("onsite.imageTitle")}</Label>
                <Input
                  id="image-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t("onsite.imageTitlePlaceholder")}
                  disabled={uploading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="image-description">
                  {t("onsite.imageDescription")}
                </Label>
                <Textarea
                  id="image-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t("onsite.imageDescriptionPlaceholder")}
                  disabled={uploading}
                  rows={3}
                />
              </div>
            </div>

            <Button
              size="lg"
              className="w-full"
              onClick={handleUpload}
              aria-live="polite"
              disabled={uploading || disabled}
            >
              {uploading ? (
                <>
                  <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                  {progressLabel ?? t("onsite.uploading")}
                </>
              ) : (
                <>
                  <Check className="h-5 w-5 mr-2" />
                  {t("onsite.confirmUpload")}
                </>
              )}
            </Button>
            {!uploading && (
              <p className="text-xs text-muted-foreground text-center">
                {t("onsite.imageCompressionNote")}
              </p>
            )}
            <Button
              size="lg"
              variant="outline"
              className="w-full"
              onClick={retakePhoto}
              disabled={uploading}
            >
              {t("onsite.retake")}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
